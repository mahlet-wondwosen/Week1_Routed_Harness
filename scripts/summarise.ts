// Usage: node --import tsx scripts/summarise.ts [ids-file]
// Reads ONLY what Harbor and the plugin wrote under runs/<CFG>/ and produces:
//   results/per_task.csv          one row per configuration x task, every figure used below
//   traces/BEST/<task>.jsonl      one record per routing decision, joined with the provider-reported usage of the
//                                 call it governed and the task outcome (the raw plugin traces stay untouched in runs/)
//   RESULTS.md                    the table between the GENERATED markers is rewritten; nothing else in the file is
// Definitions (also printed under the table):
//   passed            verifier reward >= 1 (SWE-rebench is pass/fail); a trial with no reward counts as failed
//   cost              Pi-reported usage.cost of every assistant message and cache-warm entry in the Pi session, plus
//                     sub-task child calls from the plugin trace (Best only); repriced from core/pricing.ts only
//                     where Pi reported no cost (counted in the `repriced` column)
//   cache hit rate    cacheRead / (uncached input + cacheRead + cacheWrite), summed over all calls
//   latency per call  time from the session entry before an assistant message to that assistant message entry
//   wall-clock        Harbor agent_execution finished_at - started_at
//   switches          consecutive LLM calls in a task whose provider/model differ
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_POOL, normaliseUsage, costOfUsage } from "../extensions/routed-harness/core/pricing.ts";

const ROOT = process.env.SUMMARISE_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const IDS_FILE = process.argv[2] ?? join(ROOT, "HELDOUT.md");
const CFGS = ["A", "B", "BEST"] as const;
const ID_RE = /[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+-[0-9]+/g;

const heldout = [...new Set(readFileSync(IDS_FILE, "utf8").match(ID_RE) ?? [])].sort();

function walk(d: string, pred: (p: string) => boolean, out: string[] = []): string[] {
  if (!existsSync(d)) return out;
  for (const e of readdirSync(d)) {
    const p = join(d, e);
    if (statSync(p).isDirectory()) walk(p, pred, out); else if (pred(p)) out.push(p);
  }
  return out;
}
const readJsonl = (p: string) => readFileSync(p, "utf8").split("\n").filter((l) => l.trim().startsWith("{")).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const median = (xs: number[]) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const byId = (id: string) => DEFAULT_POOL.find((m) => m.id === id);

interface Call { model: string; inputUncached: number; cacheRead: number; cacheWrite: number; output: number;
  cost: { input: number; cacheRead: number; cacheWrite: number; output: number; total: number }; repriced: boolean; latencySec: number | null }

function callFromUsage(model: string, raw: any, latencySec: number | null): Call {
  const u = normaliseUsage(raw);
  const c = raw?.cost;
  if (c && typeof c.total === "number") {
    return { model, ...u, latencySec, repriced: false,
      cost: { input: c.input ?? 0, cacheRead: c.cacheRead ?? 0, cacheWrite: c.cacheWrite ?? 0, output: c.output ?? 0, total: c.total } };
  }
  const m = byId(model);
  const part = (t: number, p?: number) => (m && p !== undefined ? (t / 1e6) * p : 0);
  const cost = { input: part(u.inputUncached, m?.inputPerMTok), cacheRead: part(u.cacheRead, m?.cacheReadPerMTok),
    cacheWrite: part(u.cacheWrite, m?.cacheWritePerMTok), output: part(u.output, m?.outputPerMTok), total: m ? costOfUsage(u, m) : 0 };
  return { model, ...u, latencySec, repriced: true, cost };
}

function sessionCalls(trialDir: string): { calls: Call[]; switches: number } {
  const files = walk(join(trialDir, "agent"), (p) => /\/sessions\//.test(p) && p.endsWith(".jsonl"));
  const calls: Call[] = [];
  for (const f of files.sort()) {
    const entries = readJsonl(f);
    let prevTs: number | null = null;
    for (const e of entries) {
      const ts = e.timestamp ? Date.parse(e.timestamp) : NaN;
      if (e.type === "message" && e.message?.role === "assistant" && e.message.usage) {
        const model = `${e.message.provider}/${e.message.model}`;
        calls.push(callFromUsage(model, e.message.usage, prevTs !== null && !isNaN(ts) ? (ts - prevTs) / 1000 : null));
      } else if (e.type === "usage" && e.usage) {
        // Pi's own idle cache refresh: paid, but not an LLM call for latency or switches
        const c = callFromUsage(`${e.provider}/${e.model}`, e.usage, null); (c as any).warm = true; calls.push(c);
      }
      if (!isNaN(ts)) prevTs = ts;
    }
  }
  const llm = calls.filter((c) => !(c as any).warm);
  let switches = 0; for (let i = 1; i < llm.length; i++) if (llm[i].model !== llm[i - 1].model) switches++;
  return { calls, switches };
}

interface Row { cfg: string; task: string; trial: string; passed: boolean; reward: number | null; error: string | null;
  calls: number; switches: number; inputUncached: number; cacheRead: number; cacheWrite: number; output: number;
  costInput: number; costCacheRead: number; costCacheWrite: number; costOutput: number; costTotal: number; repriced: number;
  cacheHitRate: number; latencies: number[]; wallSec: number | null; subtaskCalls: number }

function trialRows(cfg: string): Map<string, Row> {
  const results = walk(join(ROOT, "runs", cfg), (p) => p.endsWith("/result.json"))
    .map((p) => ({ p, j: JSON.parse(readFileSync(p, "utf8")) })).filter(({ j }) => j.trial_name && j.task_name);
  const rows = new Map<string, Row>();
  for (const { p, j } of results.sort((a, b) => String(a.j.finished_at).localeCompare(String(b.j.finished_at)))) {
    const task = (String(j.task_name).match(ID_RE) ?? [String(j.task_name)])[0];
    const dir = dirname(p);
    const rewards = j.verifier_result?.rewards ?? null;
    const reward = rewards ? Number(rewards.reward ?? Object.values(rewards)[0]) : null;
    const { calls, switches } = sessionCalls(dir);
    // sub-task children run outside the parent session; their calls are only in the plugin trace
    const traces = walk(join(dir, "agent", "routed-harness"), (f) => f.endsWith(".jsonl"));
    const childCalls: Call[] = traces.flatMap((f) => readJsonl(f)).filter((r: any) => r.kind === "subtask" && Array.isArray(r.calls))
      .flatMap((r: any) => r.calls.map((c: any) => callFromUsage(c.model, { input: c.usage.inputUncached, cacheRead: c.usage.cacheRead, cacheWrite: c.usage.cacheWrite, output: c.usage.output, ...(typeof c.usage.costReported === "number" ? { cost: { total: c.usage.costReported } } : {}) }, null)));
    const all = [...calls, ...childCalls];
    const sum = (k: keyof Call) => all.reduce((s, c) => s + (c[k] as number), 0);
    const cs = (k: keyof Call["cost"]) => all.reduce((s, c) => s + c.cost[k], 0);
    const inAll = sum("inputUncached") + sum("cacheRead") + sum("cacheWrite");
    const ae = j.agent_execution;
    rows.set(task, {
      cfg, task, trial: dir.replace(ROOT + "/", ""), reward, passed: reward !== null && reward >= 1,
      error: j.exception_info ? `${j.exception_info.exception_type}: ${String(j.exception_info.exception_message).slice(0, 120)}` : null,
      calls: all.filter((c) => !(c as any).warm).length, switches, inputUncached: sum("inputUncached"), cacheRead: sum("cacheRead"),
      cacheWrite: sum("cacheWrite"), output: sum("output"), costInput: cs("input"), costCacheRead: cs("cacheRead"),
      costCacheWrite: cs("cacheWrite"), costOutput: cs("output"), costTotal: cs("total"), repriced: all.filter((c) => c.repriced).length,
      cacheHitRate: inAll ? sum("cacheRead") / inAll : 0,
      latencies: calls.map((c) => c.latencySec).filter((x): x is number => x !== null),
      wallSec: ae?.started_at && ae?.finished_at ? (Date.parse(ae.finished_at) - Date.parse(ae.started_at)) / 1000 : null,
      subtaskCalls: childCalls.length,
    });
    if (cfg === "BEST") writeDecisionTraces(task, traces, rows.get(task)!);
  }
  return rows;
}

// One record per decision: the plugin's decision record, plus the provider-reported usage of the next call in the
// same plugin session (the call that decision governed), plus the task outcome.
function writeDecisionTraces(task: string, traceFiles: string[], row: Row) {
  const out: string[] = [];
  for (const f of traceFiles.sort()) {
    const recs = readJsonl(f);
    recs.forEach((r: any, i: number) => {
      if (r.kind !== "decision") return;
      const call = recs.slice(i + 1).find((x: any) => x.kind === "call" || x.kind === "decision");
      out.push(JSON.stringify({ task, source: f.replace(ROOT + "/", ""), ...r,
        reportedUsage: call?.kind === "call" ? { model: call.model, usage: call.usage, latencyMs: call.latencyMs } : null,
        taskOutcome: { passed: row.passed, reward: row.reward, error: row.error } }));
    });
  }
  mkdirSync(join(ROOT, "traces", "BEST"), { recursive: true });
  writeFileSync(join(ROOT, "traces", "BEST", `${task}.jsonl`), out.join("\n") + (out.length ? "\n" : ""));
}

const all: Record<string, Map<string, Row>> = {};
for (const c of CFGS) all[c] = trialRows(c);

const f2 = (x: number) => (isNaN(x) ? "n/a" : x.toFixed(2));
const f4 = (x: number) => (isNaN(x) ? "n/a" : x.toFixed(4));
const lines: string[] = [];
lines.push(`Held-out ids: ${heldout.length} (from ${IDS_FILE.replace(ROOT + "/", "")}). Generated by \`scripts/summarise.ts\` from \`runs/\`.`, "");
lines.push("| Config | Passed | Cost per passed task (USD): cache read / cache write / uncached input / output = total | Total cost (USD) | Cache hit rate | Median latency per LLM call (s) | Median wall-clock per task (s) | Switches | Missing or errored |");
lines.push("|---|---|---|---|---|---|---|---|---|");
for (const c of CFGS) {
  const rows = heldout.map((t) => all[c].get(t)).filter((r): r is Row => !!r);
  const missing = heldout.filter((t) => !all[c].has(t));
  const errored = rows.filter((r) => r.error).map((r) => r.task);
  const passed = rows.filter((r) => r.passed).length;
  const tot = (k: keyof Row) => rows.reduce((s, r) => s + (r[k] as number), 0);
  const per = (x: number) => (passed ? x / passed : NaN);
  const inAll = tot("inputUncached") + tot("cacheRead") + tot("cacheWrite");
  lines.push(`| ${c} | ${passed}/${heldout.length} | ${f4(per(tot("costCacheRead")))} / ${f4(per(tot("costCacheWrite")))} / ${f4(per(tot("costInput")))} / ${f4(per(tot("costOutput")))} = ${f4(per(tot("costTotal")))} | ${f4(tot("costTotal"))} | ${inAll ? ((tot("cacheRead") / inAll) * 100).toFixed(1) + "%" : "n/a"} | ${f2(median(rows.flatMap((r) => r.latencies)))} | ${f2(median(rows.map((r) => r.wallSec).filter((x): x is number => x !== null)))} | ${tot("switches")} | ${[...missing.map((t) => `missing ${t}`), ...errored.map((t) => `errored ${t}`)].join(", ") || "none"} |`);
}
const extra = CFGS.flatMap((c) => [...all[c].keys()].filter((t) => !heldout.includes(t)).map((t) => `${c}:${t}`));
if (extra.length) lines.push("", `Runs found for ids NOT in the held-out list (excluded from the table): ${extra.join(", ")}`);
lines.push("", "Per task, Best against A (passed, total cost USD, switches):", "", "| Task | A | B | Best |", "|---|---|---|---|");
for (const t of heldout) {
  const cell = (c: string) => { const r = all[c].get(t); return r ? `${r.passed ? "pass" : "fail"}${r.error ? " (error)" : ""}, $${f4(r.costTotal)}, ${r.switches} sw` : "missing"; };
  lines.push(`| ${t} | ${cell("A")} | ${cell("B")} | ${cell("BEST")} |`);
}

const csvHead = "config,task,trial,passed,reward,error,calls,switches,input_uncached,cache_read,cache_write,output,cost_cache_read,cost_cache_write,cost_input,cost_output,cost_total,repriced_calls,cache_hit_rate,median_latency_s,wall_s,subtask_calls";
const csv = [csvHead, ...CFGS.flatMap((c) => [...all[c].values()].map((r) => [c, r.task, r.trial, r.passed, r.reward, JSON.stringify(r.error ?? ""), r.calls, r.switches, r.inputUncached, r.cacheRead, r.cacheWrite, r.output,
  f4(r.costCacheRead), f4(r.costCacheWrite), f4(r.costInput), f4(r.costOutput), f4(r.costTotal), r.repriced, r.cacheHitRate.toFixed(4), f2(median(r.latencies)), r.wallSec ?? "", r.subtaskCalls].join(",")))];
mkdirSync(join(ROOT, "results"), { recursive: true });
writeFileSync(join(ROOT, "results", "per_task.csv"), csv.join("\n") + "\n");

const resultsPath = join(ROOT, "RESULTS.md");
const md = readFileSync(resultsPath, "utf8");
const B = "<!-- BEGIN GENERATED: scripts/summarise.ts -->", E = "<!-- END GENERATED -->";
if (!md.includes(B) || !md.includes(E)) throw new Error("RESULTS.md has no GENERATED markers");
writeFileSync(resultsPath, md.slice(0, md.indexOf(B) + B.length) + "\n" + lines.join("\n") + "\n" + md.slice(md.indexOf(E)));
console.log(lines.join("\n"));
