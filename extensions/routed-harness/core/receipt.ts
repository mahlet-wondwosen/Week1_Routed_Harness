import type { ModelPrice } from "./types.ts";
import type { TraceRecord } from "./trace.ts";
import { costOfUsage } from "./pricing.ts";

export interface Receipt {
  calls: number; switches: number; modelMix: Record<string, number>;
  costReportedUsd: number; costFromPricesUsd: number; cacheHitRate: number;
  pinnedModel: string; pinnedEstimateUsd: number; estimateNote: string;
}

// Counterfactual: same token counts priced at configuration A's model. This is an ESTIMATE only:
// it assumes the same tokens and the same cache hit rate would have occurred on A, which is not
// guaranteed (A may finish in fewer or more turns). Always printed with that label.
export function receipt(records: TraceRecord[], pool: ModelPrice[], pinnedModelId: string): Receipt {
  // parent calls, plus every call a sub-task child made (sub-task records carry the child's calls)
  const calls = [
    ...records.filter((r) => r.kind === "call"),
    ...records.filter((r) => r.kind === "subtask" && Array.isArray((r as any).calls)).flatMap((r) => (r as any).calls as TraceRecord[]),
  ];
  const mix: Record<string, number> = {};
  let reported = 0, priced = 0, cacheRead = 0, inputAll = 0, pinned = 0;
  const pin = pool.find((m) => m.id === pinnedModelId);
  for (const c of calls) {
    const model = String(c.model); mix[model] = (mix[model] ?? 0) + 1;
    const u = c.usage as any; const m = pool.find((x) => x.id === model);
    if (typeof u?.costReported === "number") reported += u.costReported;
    if (m) priced += costOfUsage(u, m);
    if (pin) pinned += costOfUsage(u, pin);
    cacheRead += u?.cacheRead ?? 0; inputAll += (u?.cacheRead ?? 0) + (u?.cacheWrite ?? 0) + (u?.inputUncached ?? 0);
  }
  return {
    calls: calls.length, switches: records.filter((r) => r.kind === "decision" && (r as any).decision?.switched).length, modelMix: mix, costReportedUsd: reported, costFromPricesUsd: priced,
    cacheHitRate: inputAll ? cacheRead / inputAll : 0, pinnedModel: pinnedModelId, pinnedEstimateUsd: pinned,
    estimateNote: "ESTIMATE: same tokens and cache hit rate repriced at the pinned model; not a measured run.",
  };
}

export function formatReceipt(r: Receipt): string {
  const mix = Object.entries(r.modelMix).map(([k, v]) => `${k} x${v}`).join(", ") || "none";
  return [
    "Routed Harness receipt",
    `calls: ${r.calls}`, `switches: ${r.switches}`, `model mix: ${mix}`,
    `cost (provider reported): $${r.costReportedUsd.toFixed(4)}`,
    `cost (repriced from price table): $${r.costFromPricesUsd.toFixed(4)}`,
    `cache hit rate: ${(r.cacheHitRate * 100).toFixed(1)}%`,
    `if pinned to ${r.pinnedModel}: ~$${r.pinnedEstimateUsd.toFixed(4)}  [${r.estimateNote}]`,
  ].join("\n");
}
