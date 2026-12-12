import type { Routed } from "./policy.ts";

const RULE_WORDS: Record<string, string> = {
  "gate:switch-not-worth-it": "stayed, because switching would lose the warm cache and save too little",
  "stepDown:dwell-hold": "stayed, because the last switch was too recent to step down again",
  "stepDown:tests-red-hold": "stayed, because tests are failing and the policy never steps down while they are red",
  "limit:cost-ceiling": "stayed, because this task has reached its cost ceiling (only floors can raise the tier now)",
  "limit:latency-step-down": "stepped down one tier, because calls are slower than the latency target and nothing is failing",
  "policy:model-not-allowed": "stayed, because the suggested model is not on the allowed list",
};

function ruleInWords(rule: string, engine: string): string {
  if (RULE_WORDS[rule]) return RULE_WORDS[rule];
  if (rule.startsWith("floor:")) return `raised to a minimum tier set by the policy (${rule.slice(6).replace(/\+/g, ", ")}); the engine cannot go below it`;
  if (rule.startsWith("engine:")) return `followed the ${engine} engine's advice`;
  return rule;
}

export function explain(r: Routed | null): string {
  if (!r) return "No routing decision recorded yet.";
  const d = r.decision, e = r.estimate, a = r.advice;
  const lines = [
    `${d.switched ? "SWITCHED to" : "Stayed on"} ${d.model} (tier ${d.tier}, effort ${d.effort}): ${ruleInWords(d.rule, a.engine)}.`,
    `  engine ${a.engine} suggested tier ${a.tier}, effort ${a.effort} (confidence ${a.confidence.toFixed(2)}): ${a.reasons.join("; ")}`,
    `  policy rule: ${d.rule}${d.floorApplied ? " (floor applied after the engine)" : ""}; ${d.reason}`,
  ];
  if (r.limits.length) lines.push(`  limits: ${r.limits.join("; ")}`);
  if (e) lines.push(
    `  priced before switching: prefix ${e.prefixTokens} tokens, cache ${e.cacheWarm ? "warm" : "cold"}; ` +
    `next call $${e.stayCallUsd.toFixed(4)} if staying vs $${e.switchCallUsd.toFixed(4)} if switching; ` +
    `over ${e.horizonCalls} calls $${e.stayHorizonUsd.toFixed(4)} vs $${e.switchHorizonUsd.toFixed(4)}`);
  return lines.join("\n");
}
