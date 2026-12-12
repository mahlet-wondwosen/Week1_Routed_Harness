import type { Estimate, ModelPrice } from "./types.ts";
import { usd } from "./pricing.ts";

export interface SwitchInputs {
  prefixTokens: number;          // tokens already in context (the cacheable prefix)
  newTokensPerCall: number;      // fresh uncached tokens added per call (tool output, user text)
  outputTokensPerCall: number;   // expected output per call
  secondsSinceLastCall: number;  // for cache warmth
  cacheResetSinceLastCall: boolean; // compaction or system prompt change
  horizonCalls: number;          // how many calls we price the decision over
}

export function isWarm(m: ModelPrice, i: SwitchInputs): boolean {
  return !i.cacheResetSinceLastCall && i.secondsSinceLastCall < m.cacheTtlSec;
}

// Cost of H consecutive calls on one model, given whether its cache is currently warm.
// First call: warm -> read prefix; cold -> write prefix (premium). Later calls read the growing prefix.
export function horizonCost(m: ModelPrice, i: SwitchInputs, warm: boolean): { first: number; total: number } {
  const H = Math.max(1, i.horizonCalls);
  let total = 0, first = 0, prefix = i.prefixTokens;
  for (let k = 0; k < H; k++) {
    const cached = k === 0 && !warm ? 0 : prefix;
    const cacheWrite = k === 0 && !warm ? prefix : 0;
    const c = usd(cached, m.cacheReadPerMTok) + usd(cacheWrite, m.cacheWritePerMTok) +
      usd(i.newTokensPerCall, m.inputPerMTok) + usd(i.outputTokensPerCall, m.outputPerMTok);
    // tokens added this call are cache-written once, so the next call can read them
    const grow = k < H - 1 ? usd(i.newTokensPerCall + i.outputTokensPerCall, Math.max(0, m.cacheWritePerMTok - m.inputPerMTok)) : 0;
    total += c + grow;
    if (k === 0) first = c;
    prefix += i.newTokensPerCall + i.outputTokensPerCall;
  }
  return { first, total };
}

// A switch never reuses the old model's cache, so the new model starts cold (prefix is written at
// the write price). Staying keeps whatever warmth exists.
export function estimate(stay: ModelPrice, sw: ModelPrice, i: SwitchInputs): Estimate {
  const stayWarm = isWarm(stay, i);
  const s = horizonCost(stay, i, stayWarm);
  const w = horizonCost(sw, i, false);
  return {
    prefixTokens: i.prefixTokens,
    cacheWarm: stayWarm,
    warmTokensIfStay: stayWarm ? i.prefixTokens : 0,
    warmTokensIfSwitch: 0,
    stayCallUsd: s.first, switchCallUsd: w.first,
    stayHorizonUsd: s.total, switchHorizonUsd: w.total,
    horizonCalls: i.horizonCalls,
  };
}

// Cost-neutral break-even: the fewest calls after which switching to a CHEAPER model wins.
export function breakEvenCalls(stay: ModelPrice, sw: ModelPrice, i: SwitchInputs, maxH = 200): number | null {
  for (let h = 1; h <= maxH; h++) {
    const e = estimate(stay, sw, { ...i, horizonCalls: h });
    if (e.switchHorizonUsd < e.stayHorizonUsd) return h;
  }
  return null;
}
