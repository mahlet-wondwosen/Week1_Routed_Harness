// Drives extensions/routed-harness/index.ts with a stand-in for Pi's ExtensionAPI. This checks the wiring
// (events -> decisions -> setModel/setThinkingLevel -> trace), not Pi itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function fakePi() {
  const handlers: Record<string, Function[]> = {};
  const commands: Record<string, any> = {};
  const tools: Record<string, any> = {};
  const calls: string[] = [];
  let model = { provider: "anthropic", id: "claude-haiku-5-5" };
  let thinking = "off";
  const pi = {
    on: (ev: string, h: Function) => ((handlers[ev] ??= []).push(h)),
    registerCommand: (n: string, o: any) => (commands[n] = o),
    registerTool: (t: any) => (tools[t.name] = t),
    setModel: async (m: any) => { calls.push(`setModel ${m.provider}/${m.id}`); model = m; thinking = "medium"; return true; },
    setThinkingLevel: (l: string) => { calls.push(`think ${l}`); thinking = l; },
    getThinkingLevel: () => thinking,
  };
  const ctx = () => ({
    get model() { return model; },
    cwd: process.cwd(),
    modelRegistry: { find: (p: string, id: string) => ({ provider: p, id }) },
    getContextUsage: () => ({ tokens: 30000 }),
    ui: { notify: (t: string) => calls.push(`notify ${t.split("\n")[0]}`) },
  });
  const emit = async (ev: string, e: any = {}) => { let r; for (const h of handlers[ev] ?? []) r = await h(e, ctx()); return r; };
  const reply = (usage: any) => emit("message_end", { message: { role: "assistant", provider: model.provider, model: model.id, usage, stopReason: "toolUse" } });
  return { pi, emit, reply, commands, tools, calls };
}

test("adapter: starts on the policy tier, steps up on failures, logs priced decisions, pins on /route off", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rh-"));
  const trace = join(dir, "t.jsonl");
  process.env.ROUTED_HARNESS_TRACE = trace;
  const { default: plugin } = await import("../extensions/routed-harness/index.ts");
  const f = fakePi();
  plugin(f.pi);
  assert.ok(f.tools.delegate_subtask && f.commands.route && f.commands.subtask);

  await f.emit("session_start", { reason: "startup" });
  assert.deepEqual(f.calls.slice(0, 2), ["setModel anthropic/claude-sonnet-5-5", "think medium"]);

  await f.emit("turn_start", { turnIndex: 0 });
  // observe-only: the plugin never returns a replacement payload
  assert.equal(await f.emit("before_provider_request", { payload: { model: "x" } }), undefined);
  await f.reply({ input: 1000, output: 200, cacheRead: 0, cacheWrite: 30000, cost: { total: 0.08 } });
  for (let i = 0; i < 3; i++) await f.emit("tool_result", { toolName: "bash", isError: true, content: [{ type: "text", text: "Traceback (most recent call last)" }], input: {} });
  await f.emit("turn_start", { turnIndex: 1 });
  assert.ok(f.calls.includes("setModel anthropic/claude-opus-5-5"));
  await f.emit("before_provider_request", { payload: {} });
  await f.reply({ input: 500, output: 100, cacheRead: 0, cacheWrite: 31000 });

  await f.commands.route.handler("", { ui: { notify: (t: string) => f.calls.push(`route ${t}`) } });
  assert.ok(f.calls.some((c) => c.startsWith("route SWITCHED to anthropic/claude-opus-5-5")));

  // policy declines a sub-task on a short prefix
  const st = await f.tools.delegate_subtask.execute("id", { goal: "Fix the pager off-by-one", files: ["pager.py"], acceptance: ["pytest"] }, undefined, undefined, { cwd: process.cwd() });
  assert.equal(st.isError, true); assert.match(st.content[0].text, /policy declined/);

  await f.commands.route.handler("off", { model: { provider: "anthropic", id: "claude-opus-5-5" }, modelRegistry: { find: (p: string, id: string) => ({ provider: p, id }) }, ui: { notify: () => {} } });
  await f.emit("agent_settled", {});

  const recs = readFileSync(trace, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const kinds = recs.map((r) => r.kind);
  for (const k of ["loaded", "start", "decision", "call", "subtask", "switch_off", "receipt"]) assert.ok(kinds.includes(k), `missing ${k}`);
  const up = recs.find((r) => r.kind === "decision" && r.decision.switched);
  assert.ok(up.estimate && up.rule && up.engineInput && up.engineOutput);
  const calls = recs.filter((r) => r.kind === "call");
  assert.equal(calls[1].model, "anthropic/claude-opus-5-5");
  assert.ok(typeof calls[0].latencyMs === "number");
  assert.ok(!recs.some((r) => r.switchDidNotTakeEffect));
  const receipt = recs.filter((r) => r.kind === "receipt").at(-1);
  assert.equal(receipt.final, true); assert.equal(receipt.receipt.calls, 2);
  assert.ok(existsSync(trace.replace(/\.jsonl$/, "") + ".receipt.txt"));
  delete process.env.ROUTED_HARNESS_TRACE;
});
