// Pi glue for Routed Harness. UNTESTED AGAINST REAL PI in the authoring sandbox (no network, Pi not installed).
// Everything under core/ and engines/ is unit-tested; this file is the thin adapter and must be checked with
// scripts/probe_model_change.sh before any held-out run. Event and method names follow the Pi extension docs
// as read during authoring; see DESIGN.md "Unverified facts".
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { loadPolicy, type PolicyCfg } from "./core/policyfile.ts";
import { DEFAULT_POOL, usableModels, normaliseUsage, priceSpreadOk } from "./core/pricing.ts";
import { route, type Routed, type RouterState } from "./core/policy.ts";
import { SignalTracker } from "./core/signals.ts";
import { Trace } from "./core/trace.ts";
import { receipt, formatReceipt } from "./core/receipt.ts";
import { explain } from "./core/explain.ts";
import { rulesEngine } from "./engines/rules.ts";
import { logisticEngine } from "./engines/logistic.ts";
import { renderSpec, validateSpec, shouldDelegate, type SubtaskSpec } from "./core/subtask.ts";
import type { Effort, Engine, Tier } from "./core/types.ts";

const here = dirname(fileURLToPath(import.meta.url));

export default function (pi: any) {
  const policyPath = process.env.ROUTED_HARNESS_POLICY ?? join(here, "..", "..", "policy", "routing-policy.jsonc");
  const cfg: PolicyCfg = loadPolicy(policyPath);
  const pool = usableModels(DEFAULT_POOL);
  const spread = priceSpreadOk(pool);
  const pinnedA = process.env.ROUTED_HARNESS_PIN_A ?? cfg.pool.tier3; // configuration A model, for the receipt estimate
  const engineName = (process.env.ROUTED_HARNESS_ENGINE ?? cfg.engine) as "rules" | "logistic";
  const engine: Engine = engineName === "logistic" ? logisticEngine() : rulesEngine(cfg);

  const sessionId = `rh-${Date.now().toString(36)}`;
  const tracePath = process.env.ROUTED_HARNESS_TRACE ?? join(process.cwd(), cfg.trace.dir, `${sessionId}.jsonl`);
  const trace = new Trace(tracePath);
  const signals = new SignalTracker();

  let enabled = process.env.ROUTED_HARNESS_OFF !== "1";
  let last: Routed | null = null;
  let lastCallAt = 0;
  let cacheReset = false;
  let turnsSinceSwitch = 99;
  let current: { tier: Tier; effort: Effort; model: string } = {
    tier: cfg.start.tier, effort: cfg.start.effort, model: cfg.pool[`tier${cfg.start.tier}` as "tier1"],
  };
  let pending: { model: string; effort: Effort } | null = null; // applied to the next provider request
  const mk = (kind: any, turn: number, extra: Record<string, unknown>) =>
    trace.write({ ts: new Date().toISOString(), kind, sessionId, turn, ...extra });

  if (!spread.ok) mk("note", 0, { warning: "model pool fails the 2-provider / 3x spread rule", spread, hint: "fill in the second provider in core/pricing.ts" });

  const state = (): RouterState => ({
    ...current, turnsSinceSwitch, cacheReset,
    secondsSinceLastCall: lastCallAt ? (Date.now() - lastCallAt) / 1000 : 1e9,
  });

  // Per-call decision, made at the start of each turn from the session signals.
  pi.on("turn_start", async (ev: any, ctx: any) => {
    if (!enabled) return;
    signals.turnIndex = ev.turnIndex;
    try { signals.prefixTokens = ctx.getContextUsage?.()?.tokens ?? signals.prefixTokens; } catch {}
    const r = route(signals.features(), state(), cfg, engine, pool);
    last = r;
    mk("decision", ev.turnIndex, {
      engine: r.advice.engine, advice: { tier: r.advice.tier, effort: r.advice.effort, reasons: r.advice.reasons, inputs: r.advice.inputs },
      floorTier: r.floorTier, decision: r.decision, estimate: r.estimate,
    });
    if (r.decision.switched || r.decision.effort !== current.effort) pending = { model: r.decision.model, effort: r.decision.effort };
    // Try the documented route too (applies from the next agent run); the payload rewrite below is what acts inside a run.
    if (r.decision.switched) {
      const m = ctx.modelRegistry?.find?.(r.decision.model.split("/")[0], r.decision.model.split("/").slice(1).join("/"));
      if (m) { try { await pi.setModel(m); } catch {} }
    }
  });

  // In-run enforcement: rewrite the outgoing request. Same-provider only (a cross-provider rewrite would still go to the
  // original provider's endpoint, see DESIGN.md). Cross-provider moves are done at sub-task boundaries instead.
  pi.on("before_provider_request", (ev: any) => {
    if (!enabled || !pending || !ev?.payload) return;
    const sameProvider = pending.model.split("/")[0] === current.model.split("/")[0];
    if (!sameProvider) return;
    const payload = { ...ev.payload, model: pending.model.split("/").slice(1).join("/") };
    mk("note", signals.turnIndex, { appliedPayloadModel: payload.model, requestedModel: pending.model });
    return payload;
  });

  // Record what the provider actually reported, per call.
  pi.on("message_end", (ev: any) => {
    const m = ev?.message;
    if (!m || m.role !== "assistant" || !m.usage) return;
    const usage = normaliseUsage(m.usage);
    const modelUsed = m.provider && m.model ? `${m.provider}/${m.model}` : (pending?.model ?? current.model);
    mk("call", signals.turnIndex, { model: modelUsed, requested: current.model, usage, pendingSwitch: pending?.model ?? null });
    lastCallAt = Date.now(); cacheReset = false; turnsSinceSwitch++;
    if (pending && modelUsed === pending.model) { current = { tier: last?.decision.tier ?? current.tier, effort: pending.effort, model: pending.model }; pending = null; turnsSinceSwitch = 0; }
    else if (pending && modelUsed !== pending.model) { mk("note", signals.turnIndex, { switchDidNotTakeEffect: { wanted: pending.model, got: modelUsed } }); pending = null; }
  });

  pi.on("tool_result", (ev: any) => {
    const text = Array.isArray(ev.content) ? ev.content.map((c: any) => c?.text ?? "").join("\n") : String(ev.content ?? "");
    const path = ev.input?.path ?? ev.input?.file_path;
    signals.observe({ toolName: ev.toolName, isError: ev.isError, outputText: text.slice(0, 4000),
      editedPath: /^(edit|write)/i.test(ev.toolName) ? path : undefined, touchedPaths: path ? [path] : [] });
  });

  // Context integrity: compaction invalidates the provider cache, so the next call is priced cold.
  pi.on("session_compact", (ev: any) => {
    if (cfg.compaction.treatAsCacheReset) cacheReset = true;
    mk("compaction", signals.turnIndex, { reason: ev?.reason, fromExtension: ev?.fromExtension, cacheResetAssumed: cfg.compaction.treatAsCacheReset });
  });

  // Level 2: delegate a written spec to a fresh-context child agent on the sub-task model.
  pi.registerCommand("subtask", {
    description: "Run a sub-task in a fresh context. Usage: /subtask <json spec with goal, files, constraints, acceptance>",
    handler: async (args: string, ctx: any) => {
      let spec: SubtaskSpec;
      try { spec = JSON.parse(args); } catch { ctx.ui?.notify?.("spec must be JSON", "error"); return; }
      const errs = validateSpec(spec, cfg.subtask.maxSpecChars);
      if (errs.length) { ctx.ui?.notify?.(errs.join("; "), "error"); return; }
      const model = cfg.pool[`tier${cfg.subtask.defaultTier}` as "tier1"];
      const prefix = signals.prefixTokens;
      mk("subtask", signals.turnIndex, { phase: "start", model, spec, parentPrefixTokens: prefix, delegateRecommended: shouldDelegate(prefix, cfg.subtask.minPrefixTokensToDelegate, cfg.subtask.enabled) });
      const out = spawnSync(process.env.ROUTED_HARNESS_PI_BIN ?? "pi", ["-p", "--no-session", "--model", model, renderSpec(spec)], { encoding: "utf8", timeout: 1000 * 60 * 20, cwd: ctx.cwd });
      mk("subtask", signals.turnIndex, { phase: "end", status: out.status, summary: (out.stdout ?? "").slice(-2000) });
      ctx.ui?.notify?.((out.stdout ?? "").slice(-1500) || `sub-task exited ${out.status}`, out.status === 0 ? "info" : "error");
    },
  });

  pi.registerCommand("route", {
    description: "/route (explain last decision) | /route off | /route on | /route receipt | /route status",
    handler: async (args: string, ctx: any) => {
      const a = (args ?? "").trim();
      const say = (t: string) => ctx.ui?.notify?.(t, "info");
      if (a === "off") { enabled = false; pending = null; mk("switch_off", signals.turnIndex, {}); say("routing off: the session stays on its current model."); return; }
      if (a === "on") { enabled = true; say("routing on"); return; }
      if (a === "receipt") { say(formatReceipt(receipt(Trace.read(tracePath), pool, pinnedA))); return; }
      if (a === "status") { say(`enabled=${enabled} engine=${engine.name} model=${current.model} effort=${current.effort} trace=${tracePath} pool ok=${spread.ok}`); return; }
      say(explain(last));
    },
  });

  pi.on("agent_end", () => {
    if (!enabled && !existsSync(tracePath)) return;
    const text = formatReceipt(receipt(Trace.read(tracePath), pool, pinnedA));
    mk("note", signals.turnIndex, { receipt: text });
    try { process.stderr.write(text + "\n"); } catch {}
  });
}
