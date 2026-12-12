import type { Advice, Decision, Effort, Engine, ModelPrice, SessionFeatures, Tier } from "./types.ts";
import type { PolicyCfg } from "./policyfile.ts";
import { byTier } from "./pricing.ts";
import { estimate, type SwitchInputs } from "./switchcost.ts";
import type { Estimate } from "./types.ts";

const effortRank: Record<Effort, number> = { low: 0, medium: 1, high: 2 };
const maxEffort = (a: Effort, b: Effort): Effort => (effortRank[a] >= effortRank[b] ? a : b);

export interface RouterState {
  tier: Tier; effort: Effort; model: string;
  turnsSinceSwitch: number;
  secondsSinceLastCall: number;
  cacheReset: boolean;      // compaction or other reset since the last call
  costSoFarUsd?: number;    // this task so far (provider-reported where available, else repriced)
  medianLatencySec?: number; // median seconds per LLM call so far in this task
}

export interface Routed { decision: Decision; advice: Advice; floorTier: Tier; estimate: Estimate | null; limits: string[] }

export function floorsFor(f: SessionFeatures, cfg: PolicyCfg): { tier: Tier; effort: Effort; why: string[] } {
  let tier = 1 as number, effort: Effort = "low"; const why: string[] = [];
  if (f.touchedSensitivePath) { tier = Math.max(tier, cfg.floors.sensitivePathMinTier); why.push("sensitive path"); }
  if (f.failingTests) { tier = Math.max(tier, cfg.floors.failingTestsMinTier); effort = maxEffort(effort, cfg.floors.minEffortWhenFailing); why.push("tests failing"); }
  if (f.failedCommandsRecent >= cfg.stepUp.failedCommands * 2) { tier = Math.max(tier, cfg.floors.repeatedFailureMinTier); why.push("repeated failures"); }
  return { tier: tier as Tier, effort, why };
}

// The engine only advises. Order: engine advice -> limits (cost ceiling, latency) -> step-down rule ->
// floors -> allowed models -> price the switch -> gate. Floors come after the engine and the limits, so
// neither an engine nor a limit can route below a floor.
export function route(f: SessionFeatures, st: RouterState, cfg: PolicyCfg, engine: Engine, pool: ModelPrice[]): Routed {
  const advice = engine.advise(f, { tier: st.tier, effort: st.effort });
  let tier = advice.tier as number; let effort = advice.effort; let rule = `engine:${engine.name}`;
  const limits: string[] = [];
  let reason = advice.reasons.join("; ");

  // cost ceiling: once reached, no step-up (floors below can still raise the tier)
  if (tier > st.tier && (st.costSoFarUsd ?? 0) >= cfg.limits.costCeilingUsdPerTask) {
    tier = st.tier; effort = st.effort; rule = "limit:cost-ceiling";
    limits.push(`cost $${(st.costSoFarUsd ?? 0).toFixed(4)} >= ceiling $${cfg.limits.costCeilingUsdPerTask}`);
    reason = `engine wanted a step up; ${limits[limits.length - 1]}`;
  }
  // latency target: above it, with the engine holding and nothing failing, step down one tier
  const nothingFailing = f.failedCommandsRecent === 0 && !f.failingTests;
  if (tier === st.tier && st.tier > 1 && nothingFailing && (st.medianLatencySec ?? 0) > cfg.limits.latencyTargetSecPerCall) {
    tier = st.tier - 1; effort = st.effort; rule = "limit:latency-step-down";
    limits.push(`median latency ${(st.medianLatencySec ?? 0).toFixed(1)}s > target ${cfg.limits.latencyTargetSecPerCall}s`);
    reason = limits[limits.length - 1];
  }

  // step-down rule: dwell time, tests green, one tier at a time
  if (tier < st.tier) {
    if (st.turnsSinceSwitch < cfg.stepDown.minDwellTurns) { tier = st.tier; effort = st.effort; rule = "stepDown:dwell-hold"; }
    else if (cfg.stepDown.requireTestsGreen && f.failingTests) { tier = st.tier; effort = st.effort; rule = "stepDown:tests-red-hold"; }
    else if (cfg.stepDown.oneTierAtATime) tier = Math.max(tier, st.tier - 1);
  }

  // floors applied AFTER the engine and the limits
  const fl = floorsFor(f, cfg);
  let floorApplied = false;
  if (tier < fl.tier) { tier = fl.tier; floorApplied = true; rule = `floor:${fl.why.join("+")}`; }
  const eff2 = maxEffort(effort, fl.effort); if (eff2 !== effort) { effort = eff2; floorApplied = true; if (!rule.startsWith("floor:")) rule = `floor:${fl.why.join("+")}`; }

  const named = pool.find((m) => m.id === (cfg.pool as Record<string, string>)[`tier${tier}`]);
  let target = named ?? byTier(pool, tier) ?? byTier(pool, st.tier);
  if (target && !cfg.allowedModels.includes(target.id)) {
    // defensive: the loader already rejects a pool model outside allowedModels
    limits.push(`${target.id} not in allowedModels`); rule = "policy:model-not-allowed"; target = pool.find((m) => m.id === st.model);
  }
  const current = pool.find((m) => m.id === st.model);
  let est: Estimate | null = null;
  let finalTier = (target?.tier ?? st.tier) as Tier; let model = target?.id ?? st.model;

  if (target && current && target.id !== current.id) {
    const inp: SwitchInputs = {
      prefixTokens: f.prefixTokens, newTokensPerCall: cfg.switchGate.expectedNewTokensPerCall,
      outputTokensPerCall: cfg.switchGate.expectedOutputTokensPerCall, secondsSinceLastCall: st.secondsSinceLastCall,
      cacheResetSinceLastCall: st.cacheReset, horizonCalls: cfg.switchGate.horizonCalls,
    };
    est = estimate(current, target, inp);
    const goingUp = target.tier > current.tier;
    // the gate only blocks voluntary downward moves; step-ups and floor moves are priced and logged, not blocked
    if (!goingUp && !floorApplied) {
      const saving = est.stayHorizonUsd - est.switchHorizonUsd;
      const frac = est.stayHorizonUsd > 0 ? saving / est.stayHorizonUsd : 0;
      if (saving < cfg.switchGate.minSavingUsd || frac < cfg.switchGate.minSavingFraction) {
        model = current.id; finalTier = current.tier; effort = st.effort; rule = "gate:switch-not-worth-it";
        reason = `switch saves $${saving.toFixed(4)} (${(frac * 100).toFixed(1)}%) over ${inp.horizonCalls} calls, below gate`;
      }
    }
  }
  return { decision: { model, effort, tier: finalTier, rule, floorApplied, switched: model !== st.model, reason }, advice, floorTier: fl.tier, estimate: est, limits };
}
