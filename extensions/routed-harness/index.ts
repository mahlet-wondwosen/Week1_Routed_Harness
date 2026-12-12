// Pi glue for Routed Harness, written against Pi 1.10.0 (@earendil-works/pi-coding-agent).
// Everything under core/ and engines/ is pure and unit-tested; this file only wires Pi events to them.
// test/adapter.test.ts drives this file with a stand-in for the Pi API; it has not been exercised against real
// Pi by its author yet (see KNOWN_GAPS.md).
//
// What this file does NOT do: it never edits the conversation, the system prompt or the outgoing payload.
// A model or effort change goes through pi.setModel() / pi.setThinkingLevel(), which Pi applies at the next
// request (agent-session.js prepareRequest reads agent.state.model each request; see DESIGN.md).
import { spawn } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, readFileSync, writeFileSync, mkdirSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { loadPolicy, type PolicyCfg } from "./core/policyfile.ts";
import { DEFAULT_POOL, usableModels, normaliseUsage, priceSpreadOk, costOfUsage } from "./core/pricing.ts";
import { route, type Routed, type RouterState } from "./core/policy.ts";
import { SignalTracker } from "./core/signals.ts";
import { Trace } from "./core/trace.ts";
import { receipt, formatReceipt } from "./core/receipt.ts";
import { explain } from "./core/explain.ts";
import { rulesEngine } from "./engines/rules.ts";
import { logisticEngine } from "./engines/logistic.ts";
import { renderSpec, validateSpec, shouldDelegate, subtaskTier, childCalls, type SubtaskSpec } from "./core/subtask.ts";
import type { Effort, Engine, Tier } from "./core/types.ts";

const here = dirname(fileURLToPath(import.meta.url));

function piVersion(): string | null {
  // walk up from the Pi entry script to its package.json
  try {
    let d = dirname(realpathSync(process.argv[1] ?? "."));
    for (let i = 0; i < 6 && d && d !== "/"; i++, d = dirname(d)) {
      const p = join(d, "package.json");
      if (existsSync(p)) { const j = JSON.parse(readFileSync(p, "utf8")); if (/pi-coding-agent/.test(j.name ?? "")) return `${j.name}@${j.version}`; }
    }
  } catch {}
  return null;
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export default function (pi: any) {
  // A sub-task child is a plain pinned Pi: it must not route, trace or delegate again.
  if (process.env.ROUTED_HARNESS_CHILD === "1") return;

  const policyPath = process.env.ROUTED_HARNESS_POLICY ?? join(here, "..", "..", "policy", "routing-policy.jsonc");
  const cfg: PolicyCfg = loadPolicy(policyPath);
  const pool = usableModels(DEFAULT_POOL);
  const spread = priceSpreadOk(pool);
  const pinnedA = process.env.ROUTED_HARNESS_PIN_A ?? cfg.pool.tier3; // configuration A model, for the receipt estimate
  const engineName = (process.env.ROUTED_HARNESS_ENGINE ?? cfg.engine) as "rules" | "logistic";
  const engine: Engine = engineName === "logistic" ? logisticEngine() : rulesEngine(cfg);

  const sessionId = `rh-${Date.now().toString(36)}`;
  const traceDir = process.env.ROUTED_HARNESS_TRACE_DIR ?? join(process.cwd(), cfg.trace.dir);
  const tracePath = process.env.ROUTED_HARNESS_TRACE ?? join(traceDir, `${sessionId}.jsonl`);
  const trace = new Trace(tracePath);
  const signals = new SignalTracker(cfg.sensitivePaths);
  const byId = (id: string) => pool.find((m) => m.id === id);

  let enabled = process.env.ROUTED_HARNESS_OFF !== "1";
  let last: Routed | null = null;
  let lastCallAt = 0;
  let requestStartedAt = 0;
  let cacheReset = false;
  let turnsSinceSwitch = 99;
  let turnSeq = 0;              // monotonic across low-level runs (Pi's turnIndex restarts at each agent_start)
  let costSoFar = 0;
  const latencies: number[] = [];
  const recentDecisions: Routed[] = [];
  let current: { tier: Tier; effort: Effort; model: string } = {
    tier: cfg.start.tier, effort: cfg.start.effort, model: cfg.pool[`tier${cfg.start.tier}` as "tier1"],
  };
  let requested: { model: string; effort: Effort; turn: number } | null = null; // asked of Pi, not yet seen in a reply
  const mk = (kind: any, extra: Record<string, unknown>) =>
    trace.write({ ts: new Date().toISOString(), kind, sessionId, turn: turnSeq, ...extra });

  mk("loaded", {
    plugin: "routed-harness", policyVersion: cfg.version, policyPath, engine: engine.name, enabled,
    pi: piVersion(), node: process.version, host: hostname(), cwd: process.cwd(), tracePath,
    harbor: existsSync("/logs/agent") ? "container with /logs/agent (Harbor trial)" : null,
    pool: pool.map((m) => m.id), spread,
  });
  if (!spread.ok) mk("note", { warning: "model pool fails the 2-provider / 3x spread rule", spread });

  const findModel = (ctx: any, id: string) => {
    const [p, ...rest] = id.split("/");
    return ctx?.modelRegistry?.find?.(p, rest.join("/"));
  };
  // Ask Pi for a model and effort. Returns what happened, for the trace.
  async function apply(ctx: any, model: string, effort: Effort): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = { model, effort };
    const activeId = ctx?.model ? `${ctx.model.provider}/${ctx.model.id}` : null;
    if (activeId !== model) {
      const m = findModel(ctx, model);
      if (!m) { out.setModel = "model not found in Pi's registry"; return out; }
      try { out.setModel = await pi.setModel(m); } catch (e: any) { out.setModel = `error: ${e?.message ?? e}`; return out; }
      if (out.setModel === false) return out; // no credentials for that provider; Pi keeps the old model
    }
    // setModel resets the thinking level to the new model's default, so the effort is set after it
    try { pi.setThinkingLevel(effort); out.thinkingLevel = pi.getThinkingLevel?.() ?? effort; } catch (e: any) { out.thinkingLevel = `error: ${e?.message ?? e}`; }
    return out;
  }

  const state = (): RouterState => ({
    ...current, turnsSinceSwitch, cacheReset,
    secondsSinceLastCall: lastCallAt ? (Date.now() - lastCallAt) / 1000 : 1e9,
    costSoFarUsd: costSoFar, medianLatencySec: median(latencies),
  });

  // Start every task on the policy's start tier, whatever model Pi was launched with.
  let initialThinking: string | null = null;
  pi.on("session_start", async (_ev: any, ctx: any) => {
    initialThinking = pi.getThinkingLevel?.() ?? null;
    const launchedWith = ctx?.model ? `${ctx.model.provider}/${ctx.model.id}` : null;
    if (!enabled) { mk("start", { launchedWith, routing: "off", note: "ROUTED_HARNESS_OFF=1, Pi stays on its launch model" }); return; }
    const applied = await apply(ctx, current.model, current.effort);
    mk("start", { launchedWith, startTier: current.tier, applied });
  });

  // Level 1, per LLM call: decide at the start of each turn from the session signals.
  pi.on("turn_start", async (ev: any, ctx: any) => {
    turnSeq++;
    if (!enabled) return;
    signals.turnIndex = turnSeq;
    try { signals.prefixTokens = ctx.getContextUsage?.()?.tokens ?? signals.prefixTokens; } catch {}
    const st = state();
    const features = signals.features();
    const r = route(features, st, cfg, engine, pool);
    last = r; recentDecisions.push(r); if (recentDecisions.length > 5) recentDecisions.shift();
    const changeEffort = r.decision.effort !== current.effort;
    let applied: Record<string, unknown> | null = null;
    if (r.decision.switched || changeEffort) {
      applied = await apply(ctx, r.decision.model, r.decision.effort);
      requested = { model: r.decision.model, effort: r.decision.effort, turn: turnSeq };
    }
    mk("decision", {
      piTurnIndex: ev?.turnIndex,
      engine: r.advice.engine,
      engineInput: r.advice.inputs, engineOutput: { tier: r.advice.tier, effort: r.advice.effort, confidence: r.advice.confidence, reasons: r.advice.reasons },
      state: { model: st.model, tier: st.tier, effort: st.effort, turnsSinceSwitch: st.turnsSinceSwitch, secondsSinceLastCall: Math.round(st.secondsSinceLastCall), cacheReset: st.cacheReset, costSoFarUsd: st.costSoFarUsd, medianLatencySec: st.medianLatencySec },
      floorTier: r.floorTier, limits: r.limits, rule: r.decision.rule, decision: r.decision, estimate: r.estimate,
      effortOnlyChange: !r.decision.switched && changeEffort, applied,
    });
  });

  // Observe only (never returns a payload): time the request for the latency figure.
  pi.on("before_provider_request", () => { requestStartedAt = Date.now(); });

  // Record what the provider actually reported, per call.
  pi.on("message_end", (ev: any) => {
    const m = ev?.message;
    if (!m || m.role !== "assistant" || !m.usage) return;
    const usage = normaliseUsage(m.usage);
    const modelUsed = m.provider && m.model ? `${m.provider}/${m.model}` : current.model;
    const latencyMs = requestStartedAt ? Date.now() - requestStartedAt : null;
    if (latencyMs !== null) latencies.push(latencyMs / 1000);
    const priced = byId(modelUsed) ? costOfUsage(usage, byId(modelUsed)!) : null;
    costSoFar += usage.costReported ?? priced ?? 0;
    mk("call", { model: modelUsed, routerModel: current.model, requested: requested?.model ?? null, usage, costPricedUsd: priced, latencyMs, stopReason: m.stopReason, thinkingLevel: m.thinkingLevel ?? null });
    lastCallAt = Date.now(); cacheReset = false; turnsSinceSwitch++; requestStartedAt = 0;
    if (requested) {
      if (modelUsed === requested.model) {
        const changedModel = current.model !== requested.model;
        current = { tier: byId(requested.model)?.tier ?? last?.decision.tier ?? current.tier, effort: requested.effort, model: requested.model };
        if (changedModel) turnsSinceSwitch = 0;
      } else {
        mk("note", { switchDidNotTakeEffect: { wanted: requested.model, got: modelUsed, requestedAtTurn: requested.turn } });
        current = { ...current, model: modelUsed, tier: byId(modelUsed)?.tier ?? current.tier };
      }
      requested = null;
    }
  });

  pi.on("tool_result", (ev: any) => {
    const text = Array.isArray(ev.content) ? ev.content.map((c: any) => c?.text ?? "").join("\n") : String(ev.content ?? "");
    const path = ev.input?.path ?? ev.input?.file_path;
    signals.observe({ toolName: ev.toolName, isError: ev.isError, outputText: text.slice(0, 4000),
      editedPath: /^(edit|write)/i.test(ev.toolName ?? "") ? path : undefined, touchedPaths: path ? [path] : [] });
  });

  // Context integrity: compaction rewrites the prefix, so the provider cache is gone; price the next call cold.
  pi.on("session_compact", (ev: any) => {
    if (cfg.compaction.treatAsCacheReset) cacheReset = true;
    mk("compaction", { reason: ev?.reason, fromExtension: ev?.fromExtension, willRetry: ev?.willRetry, cacheResetAssumed: cfg.compaction.treatAsCacheReset });
  });

  // Level 2: a sub-task runs in a fresh child Pi that sees only the written spec.
  async function runSubtask(spec: SubtaskSpec, cwd: string, signal?: AbortSignal): Promise<{ ok: boolean; text: string }> {
    const errs = validateSpec(spec, cfg.subtask.maxSpecChars);
    const prefix = signals.prefixTokens;
    const delegate = shouldDelegate(prefix, cfg.subtask.minPrefixTokensToDelegate, cfg.subtask.enabled && enabled);
    if (errs.length || !delegate) {
      const why = errs.length ? `invalid spec: ${errs.join("; ")}` : `policy declined: parent prefix ${prefix} tokens < ${cfg.subtask.minPrefixTokensToDelegate} (or routing/sub-tasks off); do this work inline`;
      mk("subtask", { phase: "declined", why, spec, parentPrefixTokens: prefix });
      return { ok: false, text: why };
    }
    const tier = subtaskTier(spec, cfg.subtask.defaultTier, cfg.floors.sensitivePathMinTier, (p) => signals.isSensitive(p));
    const model = cfg.pool[`tier${tier}` as "tier1"];
    const text = renderSpec(spec);
    mk("subtask", { phase: "start", model, tier, spec, contextGiven: { kind: "spec only, no parent history", chars: text.length }, parentPrefixTokens: prefix });
    const t0 = Date.now();
    const bin = process.env.ROUTED_HARNESS_PI_BIN;
    const [cmd, pre] = bin ? [bin, [] as string[]] : [process.execPath, [process.argv[1]]];
    const res = await new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
      const child = spawn(cmd, [...pre, "--mode", "json", "-p", "--no-session", "--model", model, "--thinking", "low", text], {
        cwd, env: { ...process.env, ROUTED_HARNESS_CHILD: "1", ROUTED_HARNESS_OFF: "1" }, stdio: ["ignore", "pipe", "pipe"],
      });
      let out = "", err = "";
      child.stdout.on("data", (d) => (out += d)); child.stderr.on("data", (d) => (err += d));
      const kill = () => child.kill("SIGTERM");
      const timer = setTimeout(kill, 20 * 60 * 1000);
      signal?.addEventListener?.("abort", kill);
      child.on("close", (code) => { clearTimeout(timer); resolve({ code, out, err }); });
      child.on("error", (e) => { clearTimeout(timer); resolve({ code: -1, out, err: String(e) }); });
    });
    const calls = childCalls(res.out).map((c) => {
      const usage = normaliseUsage(c.usageRaw);
      const priced = byId(c.model) ? costOfUsage(usage, byId(c.model)!) : null;
      costSoFar += usage.costReported ?? priced ?? 0;
      return { kind: "call", model: c.model, usage, costPricedUsd: priced };
    });
    const summary = calls.length ? childCalls(res.out).at(-1)!.text : res.err.slice(-1500);
    mk("subtask", { phase: "end", model, exitCode: res.code, durationMs: Date.now() - t0, calls, summary: summary.slice(-2000) });
    return { ok: res.code === 0, text: summary || `sub-task exited ${res.code}` };
  }

  if (cfg.subtask.enabled) {
    pi.registerTool?.({
      name: "delegate_subtask",
      label: "Delegate sub-task",
      description: "Hand a self-contained piece of work to a fresh agent that sees ONLY the written spec (no conversation history). " +
        "Use it for a narrow, well-specified change when the conversation is already long. The routing policy may decline.",
      promptSnippet: "Delegate a narrow, well-specified change to a fresh-context agent",
      parameters: {
        type: "object",
        properties: {
          goal: { type: "string", description: "What must be true when the sub-task is done" },
          files: { type: "array", items: { type: "string" }, description: "Files or directories in scope" },
          constraints: { type: "array", items: { type: "string" }, description: "What the sub-agent must not do" },
          acceptance: { type: "array", items: { type: "string" }, description: "Checks that prove it is done, e.g. a test command" },
          notes: { type: "string", description: "Facts the parent already knows, so the child does not rediscover them" },
        },
        required: ["goal", "files", "acceptance"],
      },
      async execute(_id: string, params: any, signal: AbortSignal, _onUpdate: unknown, ctx: any) {
        const spec: SubtaskSpec = { goal: params.goal, files: params.files ?? [], constraints: params.constraints ?? [], acceptance: params.acceptance ?? [], notes: params.notes };
        const r = await runSubtask(spec, ctx?.cwd ?? process.cwd(), signal);
        return { content: [{ type: "text", text: r.text }], details: {}, isError: !r.ok };
      },
    });
  }

  pi.registerCommand("subtask", {
    description: "Run a sub-task in a fresh context. Usage: /subtask <json spec with goal, files, constraints, acceptance>",
    handler: async (args: string, ctx: any) => {
      let spec: SubtaskSpec;
      try { spec = JSON.parse(args); } catch { ctx.ui?.notify?.("spec must be JSON", "error"); return; }
      const r = await runSubtask({ constraints: [], ...spec }, ctx.cwd);
      ctx.ui?.notify?.(r.text.slice(-1500), r.ok ? "info" : "error");
    },
  });

  pi.registerCommand("route", {
    description: "/route (explain recent decisions) | /route off | /route on | /route receipt | /route status",
    handler: async (args: string, ctx: any) => {
      const a = (args ?? "").trim();
      const say = (t: string) => ctx.ui?.notify?.(t, "info");
      if (a === "off") {
        enabled = false; requested = null;
        const applied = await apply(ctx, cfg.off.pinModel, (initialThinking as Effort) ?? cfg.start.effort);
        mk("switch_off", { pinnedTo: cfg.off.pinModel, applied });
        say(`routing off: pinned to ${cfg.off.pinModel}; no more switches until /route on.`); return;
      }
      if (a === "on") { enabled = true; mk("switch_on", {}); say("routing on"); return; }
      if (a === "receipt") { say(formatReceipt(receipt(Trace.read(tracePath), pool, pinnedA))); return; }
      if (a === "status") { say(`enabled=${enabled} engine=${engine.name} model=${current.model} effort=${current.effort} cost so far=$${costSoFar.toFixed(4)} trace=${tracePath}`); return; }
      // newest first
      say(recentDecisions.length ? recentDecisions.slice(-3).reverse().map(explain).join("\n\n") : explain(null));
    },
  });

  // Receipt: agent_end can fire more than once per task (retries, compaction), so the receipt file is rewritten
  // each time and the last one stands; agent_settled marks the final one.
  const writeReceipt = (final: boolean) => {
    const r = receipt(Trace.read(tracePath), pool, pinnedA);
    const text = formatReceipt(r);
    try { mkdirSync(dirname(tracePath), { recursive: true }); writeFileSync(tracePath.replace(/\.jsonl$/, "") + ".receipt.txt", text + "\n"); } catch {}
    mk("receipt", { final, receipt: r });
    try { process.stderr.write(text + "\n"); } catch {}
  };
  pi.on("agent_end", () => writeReceipt(false));
  pi.on("agent_settled", () => writeReceipt(true));
}
