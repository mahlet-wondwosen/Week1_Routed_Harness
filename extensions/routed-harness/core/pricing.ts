import type { ModelPrice, Usage } from "./types.ts";

// Prices: USD per million tokens. Anthropic rows come from the public pricing page
// (platform.claude.com, fetched during research for this repo). Rows with verified:false are
// PLACEHOLDERS: the author must replace them with the real figures for the second provider
// before any held-out run (see KNOWN_GAPS.md). The loader refuses to route with unverified rows.
export const DEFAULT_POOL: ModelPrice[] = [
  { id: "anthropic/claude-haiku-5-5", provider: "anthropic", tier: 1,
    inputPerMTok: 0.10, outputPerMTok: 0.50, cacheWritePerMTok: 0.125, cacheReadPerMTok: 0.01,
    cacheTtlSec: 300, priceSource: "Anthropic pricing page, prompts up to 100K tokens", verified: true },
  { id: "anthropic/claude-sonnet-5-5", provider: "anthropic", tier: 2,
    inputPerMTok: 2, outputPerMTok: 10, cacheWritePerMTok: 2.5, cacheReadPerMTok: 0.10,
    cacheTtlSec: 300, priceSource: "Anthropic pricing page", verified: true },
  { id: "anthropic/claude-opus-5-5", provider: "anthropic", tier: 3,
    inputPerMTok: 4, outputPerMTok: 20, cacheWritePerMTok: 5, cacheReadPerMTok: 0.20,
    cacheTtlSec: 300, priceSource: "Anthropic pricing page", verified: true },
  // Second provider (Google). Used as configuration B candidate and to meet the two-provider pool rule.
  // Not used by in-run routing: cross-provider switches inside a run are not supported (see DESIGN.md).
  { id: "google/gemini-2.5-flash-lite", provider: "google", tier: 1,
    inputPerMTok: 0.10, outputPerMTok: 0.40, cacheWritePerMTok: 0.10, cacheReadPerMTok: 0.01,
    cacheTtlSec: 300, priceSource: "aistudio.google.com/docs/pricing, paid tier, fetched 2026-12-12. No separate cache write price listed (input price used); explicit cache storage $1.00/MTok/hour not modelled", verified: true },
];

export function usableModels(pool: ModelPrice[]): ModelPrice[] {
  return pool.filter((m) => m.verified && [m.inputPerMTok, m.outputPerMTok, m.cacheWritePerMTok, m.cacheReadPerMTok].every(Number.isFinite));
}

export function byTier(pool: ModelPrice[], tier: number): ModelPrice | undefined {
  const c = usableModels(pool).filter((m) => m.tier === tier);
  return c.sort((a, b) => a.outputPerMTok - b.outputPerMTok)[0];
}

export function priceSpreadOk(pool: ModelPrice[]): { ok: boolean; ratio: number; providers: number } {
  const u = usableModels(pool);
  const providers = new Set(u.map((m) => m.provider)).size;
  if (!u.length) return { ok: false, ratio: 0, providers: 0 };
  const blended = (m: ModelPrice) => m.inputPerMTok + m.outputPerMTok;
  const ratio = Math.max(...u.map(blended)) / Math.min(...u.map(blended));
  return { ok: providers >= 2 && ratio >= 3, ratio, providers };
}

export function usd(tokens: number, perMTok: number): number {
  return (tokens / 1e6) * perMTok;
}

export function costOfUsage(u: Usage, m: ModelPrice): number {
  return usd(u.inputUncached, m.inputPerMTok) + usd(u.cacheRead, m.cacheReadPerMTok) +
    usd(u.cacheWrite, m.cacheWritePerMTok) + usd(u.output, m.outputPerMTok);
}

// Normalise whatever Pi reports into Usage. Field names are tried in order because the exact
// shape was not confirmed from the docs (see DESIGN.md "Unverified facts").
export function normaliseUsage(raw: any): Usage {
  const n = (...ks: string[]) => { for (const k of ks) if (typeof raw?.[k] === "number") return raw[k] as number; return 0; };
  return {
    inputUncached: n("input", "inputTokens", "input_tokens"),
    cacheRead: n("cacheRead", "cache_read", "cache_read_input_tokens"),
    cacheWrite: n("cacheWrite", "cache_write", "cache_creation_input_tokens"),
    output: n("output", "outputTokens", "output_tokens"),
    costReported: typeof raw?.cost?.total === "number" ? raw.cost.total : undefined,
  };
}
