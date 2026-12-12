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
}

export interface Routed { decision: Decision; advice: Advice; floorTier: Tier; estimate: Estimate | null }

export function floorsFor(f: SessionFeatures, cfg: PolicyCfg): { tier: Tier; effort: Effort; why: string[] } {
  let tier = 1 as number, effort: Effort = "low"; const why: string[] = [];
  if (f.touchedSensitivePath) { tier = Math.max(tier, cfg.floors.sensitivePathMinTier); why.push("sensitive path"); }
  if (f.failingTests) { tier = Math.max(tier, cfg.floors.failingTestsMinTier); effort = maxEffort(effort, cfg.floors.minEffortWhenFailing); why.push("tests failing"); }
  if (f.failedCommandsRecent >= cfg.stepUp.failedCommands * 2) { tier = Math.max(tier, cfg.floors.repeatedFailureMinTier); why.push("repeated failures"); }
  return { tier: tier as Tier, effort, why };
}

// The engine only advises. Order: engine advice -> step-down rule gates -> floors -> price the switch -> gate.
export function route(f: SessionFeatures, st: RouterState, cfg: PolicyCfg, engine: Engine, pool: ModelPrice[]): Routed {
  const advice = engine.advise(f, { tier: st.tier, effort: st.effort });
  let tier = advice.tier as number; let effort = advice.effort; let rule = `engine:${engine.name}`;

  // step-down rule: one tier at a time, dwell time, tests green
  if (tier < st.tier) {
    if (st.turnsSinceSwitch < cfg.stepDown.minDwellTurns) { tier = st.tier; effort = st.effort; rule = "stepDown:dwell-hold"; }
    else if (cfg.stepDown.requireTestsGreen && f.failingTests) { tier = st.tier; effort = st.effort; rule = "stepDown:tests-red-hold"; }
    else if (cfg.stepDown.oneTierAtATime) tier = Math.max(tier, st.tier - 1);
  }

  // floors applied AFTER the engine
  const fl = floorsFor(f, cfg);
  let floorApplied = false;
  if (tier < fl.tier) { tier = fl.tier; floorApplied = true; rule = `floor:${fl.why.join("+")}`; }
  const eff2 = maxEffort(effort, fl.effort); if (eff2 !== effort) { effort = eff2; floorApplied = true; }

  const named = pool.find((m) => m.id === (cfg.pool as Record<string, string>)[`tier${tier}`]);
  const target = named ?? byTier(pool, tier) ?? byTier(pool, st.tier);
  const current = pool.find((m) => m.id === st.model);
  let est: Estimate | null = null;
  let finalTier = tier as Tier; let model = target?.id ?? st.model; let reason = advice.reasons.join("; ");

  if (target && current && target.id !== current.id) {
    const inp: SwitchInputs = {
      prefixTokens: f.prefixTokens, newTokensPerCall: cfg.switchGate.expectedNewTokensPerCall,
      outputTokensPerCall: cfg.switchGate.expectedOutputTokensPerCall, secondsSinceLastCall: st.secondsSinceLastCall,
      cacheResetSinceLastCall: st.cacheReset, horizonCalls: cfg.switchGate.horizonCalls,
    };
    est = estimate(current, target, inp);
    const goingUp = target.tier > current.tier;
    if (!goingUp && !floorApplied) {
      const saving = est.stayHorizonUsd - est.switchHorizonUsd;
      const frac = est.stayHorizonUsd > 0 ? saving / est.stayHorizonUsd : 0;
      if (saving < cfg.switchGate.minSavingUsd || frac < cfg.switchGate.minSavingFraction) {
        model = current.id; finalTier = current.tier; effort = st.effort; rule = "gate:switch-not-worth-it";
        reason = `switch saves $${saving.toFixed(4)} (${(frac * 100).toFixed(1)}%) over ${inp.horizonCalls} calls, below gate`;
      }
    }
  }
  return { decision: { model, effort, tier: finalTier, rule, floorApplied, switched: model !== st.model, reason }, advice, floorTier: fl.tier, estimate: est };
}
