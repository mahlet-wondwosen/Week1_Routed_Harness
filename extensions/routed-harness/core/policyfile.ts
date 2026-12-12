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

export interface PolicyCfg {
  version: number;
  pool: { tier1: string; tier2: string; tier3: string };
  start: { tier: 1 | 2 | 3; effort: "low" | "medium" | "high" };
  engine: "rules" | "logistic";
  floors: { sensitivePathMinTier: number; failingTestsMinTier: number; repeatedFailureMinTier: number; minEffortWhenFailing: "low" | "medium" | "high" };
  stepUp: { failedCommands: number; sameRegionEdits: number; turnsWithoutProgress: number };
  stepDown: { cleanTurnsInARow: number; minDwellTurns: number; requireTestsGreen: boolean; oneTierAtATime: boolean };
  switchGate: { horizonCalls: number; minSavingUsd: number; minSavingFraction: number; expectedNewTokensPerCall: number; expectedOutputTokensPerCall: number; forcedStepUpsSkipGate: boolean };
  subtask: { enabled: boolean; maxSpecChars: number; minPrefixTokensToDelegate: number; defaultTier: 1 | 2 | 3 };
  compaction: { treatAsCacheReset: boolean };
  trace: { dir: string };
}

export function parsePolicy(text: string): PolicyCfg {
  const cfg = JSON.parse(stripJsonc(text)) as PolicyCfg;
  for (const k of ["pool", "start", "floors", "stepUp", "stepDown", "switchGate", "subtask"] as const)
    if (!cfg[k]) throw new Error(`policy missing section: ${k}`);
  return cfg;
}
export const loadPolicy = (path: string) => parsePolicy(readFileSync(path, "utf8"));
