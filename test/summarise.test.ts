// Runs scripts/summarise.ts on a synthetic Harbor job layout and checks the figures by hand arithmetic.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const msg = (ts: string, model: string, usage: any) => JSON.stringify({ type: "message", timestamp: ts, message: { role: "assistant", provider: "anthropic", model, usage } });
const tool = (ts: string) => JSON.stringify({ type: "message", timestamp: ts, message: { role: "toolResult" } });

function trial(root: string, cfg: string, task: string, reward: number, session: string[], trace?: string[]) {
  const d = join(root, "runs", cfg, cfg, `${task}__x`);
  mkdirSync(join(d, "agent", "pi", "sessions"), { recursive: true });
  writeFileSync(join(d, "result.json"), JSON.stringify({ trial_name: `${task}__x`, task_name: task, finished_at: "2026-12-12T10:00:00Z",
    verifier_result: { rewards: { reward } }, agent_execution: { started_at: "2026-12-12T09:00:00Z", finished_at: "2026-12-12T09:10:00Z" } }));
  writeFileSync(join(d, "agent", "pi", "sessions", "s.jsonl"), session.join("\n") + "\n");
  if (trace) { mkdirSync(join(d, "agent", "routed-harness"), { recursive: true }); writeFileSync(join(d, "agent", "routed-harness", "rh-1.jsonl"), trace.join("\n") + "\n"); }
}

test("summarise: pass count, cost split, cache rate, latency, switches, decision traces", () => {
  const root = mkdtempSync(join(tmpdir(), "rh-sum-"));
  writeFileSync(join(root, "HELDOUT.md"), "# ids\nowner__repo-1\nowner__repo-2\n");
  writeFileSync(join(root, "RESULTS.md"), "# RESULTS\n<!-- BEGIN GENERATED: scripts/summarise.ts -->\nold\n<!-- END GENERATED -->\nprose stays\n");
  const u = (i: number, r: number, w: number, o: number, c: any) => ({ input: i, cacheRead: r, cacheWrite: w, output: o, cost: c });
  for (const cfg of ["A", "B"]) {
    trial(root, cfg, "owner__repo-1", 1, [tool("2026-12-12T09:00:00Z"), msg("2026-12-12T09:00:04Z", "claude-opus-5-5", u(100, 900, 0, 50, { input: 0.1, cacheRead: 0.2, cacheWrite: 0, output: 0.3, total: 0.6 }))]);
    trial(root, cfg, "owner__repo-2", 0, [tool("2026-12-12T09:00:00Z"), msg("2026-12-12T09:00:02Z", "claude-opus-5-5", u(100, 0, 900, 50, { input: 0.1, cacheRead: 0, cacheWrite: 0.3, output: 0.3, total: 0.7 }))]);
  }
  const dec = (sw: boolean) => JSON.stringify({ kind: "decision", rule: sw ? "engine:rules" : "engine:rules", decision: { switched: sw }, estimate: null });
  const call = (m: string) => JSON.stringify({ kind: "call", model: m, usage: { inputUncached: 1, cacheRead: 0, cacheWrite: 0, output: 1 } });
  trial(root, "BEST", "owner__repo-1", 1,
    [tool("2026-12-12T09:00:00Z"), msg("2026-12-12T09:00:01Z", "claude-sonnet-5-5", u(100, 900, 0, 50, { input: 0.01, cacheRead: 0.02, cacheWrite: 0, output: 0.03, total: 0.06 })),
     tool("2026-12-12T09:00:02Z"), msg("2026-12-12T09:00:05Z", "claude-opus-5-5", u(100, 0, 900, 50, { input: 0.01, cacheRead: 0, cacheWrite: 0.04, output: 0.03, total: 0.08 }))],
    [dec(false), call("anthropic/claude-sonnet-5-5"), dec(true), call("anthropic/claude-opus-5-5")]);
  const r = spawnSync(process.execPath, ["--import", "tsx", join(process.cwd(), "scripts", "summarise.ts")], { env: { ...process.env, SUMMARISE_ROOT: root }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const md = readFileSync(join(root, "RESULTS.md"), "utf8");
  assert.match(md, /prose stays/); assert.doesNotMatch(md, /\nold\n/);
  // A: 1/2 passed; total 1.3 per 1 passed; cache read 900 of 2000 input tokens = 45.0%; latencies 4 and 2 -> median 3
  assert.match(md, /\| A \| 1\/2 \| 0\.2000 \/ 0\.3000 \/ 0\.2000 \/ 0\.6000 = 1\.3000 \| 1\.3000 \| 45\.0% \| 3\.00 \| 600\.00 \| 0 \|/);
  // BEST: one switch, owner__repo-2 missing
  assert.match(md, /\| BEST \| 1\/2 \|.*\| 1 \| missing owner__repo-2 \|/);
  const dt = readFileSync(join(root, "traces", "BEST", "owner__repo-1.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(dt.length, 2); assert.equal(dt[1].reportedUsage.model, "anthropic/claude-opus-5-5"); assert.equal(dt[1].taskOutcome.passed, true);
});
