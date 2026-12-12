import { readFileSync } from "node:fs";

export function stripJsonc(src: string): string {
  let out = "", i = 0, inStr = false;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (inStr) { out += c; if (c === "\\") { out += n; i += 2; continue; } if (c === '"') inStr = false; i++; continue; }
    if (c === '"') { inStr = true; out += c; i++; continue; }
    if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { i += 2; while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) i++; i += 2; continue; }
    out += c; i++;
  }
  return out;
}

type Eff = "low" | "medium" | "high";

export interface PolicyCfg {
  version: number;
  pool: { tier1: string; tier2: string; tier3: string };
  allowedModels: string[];
  limits: { costCeilingUsdPerTask: number; latencyTargetSecPerCall: number };
  start: { tier: 1 | 2 | 3; effort: Eff };
  engine: "rules" | "logistic";
  sensitivePaths: string[];
  floors: { sensitivePathMinTier: number; failingTestsMinTier: number; repeatedFailureMinTier: number; minEffortWhenFailing: Eff };
  stepUp: { failedCommands: number; sameRegionEdits: number; turnsWithoutProgress: number };
  stepDown: { cleanTurnsInARow: number; minDwellTurns: number; requireTestsGreen: boolean; oneTierAtATime: boolean };
  switchGate: { horizonCalls: number; minSavingUsd: number; minSavingFraction: number; expectedNewTokensPerCall: number; expectedOutputTokensPerCall: number };
  subtask: { enabled: boolean; maxSpecChars: number; minPrefixTokensToDelegate: number; defaultTier: 1 | 2 | 3 };
  off: { pinModel: string };
  compaction: { treatAsCacheReset: boolean };
  trace: { dir: string };
}

const EFFORTS = ["low", "medium", "high"];

// Every key the router reads is checked here, so a missing, renamed or out-of-range key stops the plugin from
// loading instead of silently reading as undefined or 0 (the review-floor-quiet scenario).
export function validatePolicy(cfg: any): string[] {
  const errs: string[] = [];
  const num = (path: string, lo = 0, hi = Infinity) => {
    const v = path.split(".").reduce((o, k) => o?.[k], cfg);
    if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) errs.push(`${path} must be a number in [${lo}, ${hi}], got ${JSON.stringify(v)}`);
  };
  const bool = (path: string) => {
    const v = path.split(".").reduce((o, k) => o?.[k], cfg);
    if (typeof v !== "boolean") errs.push(`${path} must be true or false, got ${JSON.stringify(v)}`);
  };
  const str = (path: string, allowed?: string[]) => {
    const v = path.split(".").reduce((o, k) => o?.[k], cfg);
    if (typeof v !== "string" || (allowed && !allowed.includes(v))) errs.push(`${path} must be ${allowed ? allowed.join("|") : "a string"}, got ${JSON.stringify(v)}`);
  };
  num("version", 1);
  for (const t of ["tier1", "tier2", "tier3"]) str(`pool.${t}`);
  if (!Array.isArray(cfg?.allowedModels) || !cfg.allowedModels.length) errs.push("allowedModels must be a non-empty list");
  else for (const t of ["tier1", "tier2", "tier3"]) {
    const m = cfg?.pool?.[t];
    if (typeof m === "string" && !cfg.allowedModels.includes(m)) errs.push(`pool.${t} (${m}) is not in allowedModels`);
  }
  if (typeof cfg?.off?.pinModel === "string" && Array.isArray(cfg?.allowedModels) && !cfg.allowedModels.includes(cfg.off.pinModel))
    errs.push(`off.pinModel (${cfg.off.pinModel}) is not in allowedModels`);
  num("limits.costCeilingUsdPerTask", 0); num("limits.latencyTargetSecPerCall", 0);
  num("start.tier", 1, 3); str("start.effort", EFFORTS);
  str("engine", ["rules", "logistic"]);
  if (!Array.isArray(cfg?.sensitivePaths) || cfg.sensitivePaths.some((s: unknown) => typeof s !== "string" || !s)) errs.push("sensitivePaths must be a list of non-empty strings");
  num("floors.sensitivePathMinTier", 1, 3); num("floors.failingTestsMinTier", 1, 3); num("floors.repeatedFailureMinTier", 1, 3);
  str("floors.minEffortWhenFailing", EFFORTS);
  num("stepUp.failedCommands", 1); num("stepUp.sameRegionEdits", 1); num("stepUp.turnsWithoutProgress", 1);
  num("stepDown.cleanTurnsInARow", 1); num("stepDown.minDwellTurns", 0); bool("stepDown.requireTestsGreen"); bool("stepDown.oneTierAtATime");
  num("switchGate.horizonCalls", 1); num("switchGate.minSavingUsd", 0); num("switchGate.minSavingFraction", 0, 1);
  num("switchGate.expectedNewTokensPerCall", 0); num("switchGate.expectedOutputTokensPerCall", 0);
  bool("subtask.enabled"); num("subtask.maxSpecChars", 1); num("subtask.minPrefixTokensToDelegate", 0); num("subtask.defaultTier", 1, 3);
  str("off.pinModel");
  bool("compaction.treatAsCacheReset");
  str("trace.dir");
  return errs;
}

export function parsePolicy(text: string): PolicyCfg {
  const cfg = JSON.parse(stripJsonc(text));
  const errs = validatePolicy(cfg);
  if (errs.length) throw new Error(`routing policy rejected:\n- ${errs.join("\n- ")}`);
  return cfg as PolicyCfg;
}
export const loadPolicy = (path: string) => parsePolicy(readFileSync(path, "utf8"));
