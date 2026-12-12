import type { Advice, Engine, SessionFeatures, Tier, Effort } from "../core/types.ts";

// Engine 2: logistic score of "this session is struggling", no LLM.
// WEIGHTS ARE HAND-SET, NOT TRAINED. Replace by fitting on tuning traces (scripts/fit_logistic.py is a stub plan,
// see KNOWN_GAPS.md). Until then results from this engine must be reported as "hand-set weights".
export const DEFAULT_WEIGHTS = { bias: -2.0, failed: 0.55, tests: 0.9, edits: 0.35, noprog: 0.25, clean: -0.3, sens: 0.6 };
export type Weights = typeof DEFAULT_WEIGHTS;

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

export function struggleScore(f: SessionFeatures, w: Weights = DEFAULT_WEIGHTS): number {
  return sigmoid(w.bias + w.failed * f.failedCommandsRecent + w.tests * +f.failingTests + w.edits * f.sameRegionEdits +
    w.noprog * f.turnsWithoutProgress + w.clean * f.cleanTurnsInARow + w.sens * +f.touchedSensitivePath);
}

export function logisticEngine(w: Weights = DEFAULT_WEIGHTS, hi = 0.65, lo = 0.2): Engine {
  return {
    name: "logistic",
    advise(f: SessionFeatures, cur: { tier: Tier; effort: Effort }): Advice {
      const p = struggleScore(f, w);
      let tier = cur.tier as number; let effort = cur.effort; const reasons = [`struggle p=${p.toFixed(2)} (hi ${hi}, lo ${lo})`];
      if (p >= hi) { tier = Math.min(3, tier + 1); effort = "high"; reasons.push("step up"); }
      else if (p <= lo) { tier = Math.max(1, tier - 1); effort = "low"; reasons.push("step down"); }
      else reasons.push("hold");
      return { engine: "logistic", tier: tier as Tier, effort, confidence: Math.abs(p - 0.5) * 2, inputs: { ...f, p }, reasons };
    },
  };
}
