import type { Advice, Engine, SessionFeatures, Tier, Effort } from "../core/types.ts";
import type { PolicyCfg } from "../core/policyfile.ts";

// Engine 1: transparent thresholds, no LLM, no training.
export function rulesEngine(cfg: PolicyCfg): Engine {
  return {
    name: "rules",
    advise(f: SessionFeatures, cur: { tier: Tier; effort: Effort }): Advice {
      const reasons: string[] = [];
      let tier = cur.tier as number;
      let effort: Effort = cur.effort;
      const up = cfg.stepUp;
      if (f.failedCommandsRecent >= up.failedCommands) { tier += 1; reasons.push(`failed commands ${f.failedCommandsRecent} >= ${up.failedCommands}`); }
      if (f.sameRegionEdits >= up.sameRegionEdits) { tier += 1; reasons.push(`same-file edits ${f.sameRegionEdits} >= ${up.sameRegionEdits}`); }
      if (f.turnsWithoutProgress >= up.turnsWithoutProgress) { tier += 1; reasons.push(`no progress for ${f.turnsWithoutProgress} turns`); }
      if (tier > cur.tier) { tier = Math.min(3, cur.tier + 1); effort = effort === "low" ? "medium" : "high"; }
      else if (f.cleanTurnsInARow >= cfg.stepDown.cleanTurnsInARow && (!cfg.stepDown.requireTestsGreen || !f.failingTests)) {
        tier = Math.max(1, cur.tier - 1); effort = "low";
        reasons.push(`${f.cleanTurnsInARow} clean turns, tests green`);
      } else reasons.push("no trigger, hold");
      return { engine: "rules", tier: tier as Tier, effort, confidence: 0.6, inputs: { ...f }, reasons };
    },
  };
}
