import type { Routed } from "./policy.ts";

export function explain(r: Routed | null): string {
  if (!r) return "No routing decision recorded yet.";
  const d = r.decision, e = r.estimate, a = r.advice;
  const lines = [
    `decision: ${d.model} effort=${d.effort} tier=${d.tier} switched=${d.switched}`,
    `rule: ${d.rule}${d.floorApplied ? " (floor applied after engine)" : ""}`,
    `engine ${a.engine} advised tier ${a.tier} effort ${a.effort}: ${a.reasons.join("; ")}`,
    `reason: ${d.reason}`,
  ];
  if (e) lines.push(
    `switch priced: prefix ${e.prefixTokens} tok, cache ${e.cacheWarm ? "warm" : "cold"}; ` +
    `next call stay $${e.stayCallUsd.toFixed(4)} vs switch $${e.switchCallUsd.toFixed(4)}; ` +
    `${e.horizonCalls}-call horizon stay $${e.stayHorizonUsd.toFixed(4)} vs switch $${e.switchHorizonUsd.toFixed(4)}`);
  return lines.join("\n");
}
