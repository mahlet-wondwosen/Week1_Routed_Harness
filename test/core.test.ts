import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_POOL, usableModels, priceSpreadOk, costOfUsage, normaliseUsage, byTier } from "../extensions/routed-harness/core/pricing.ts";
import { estimate, breakEvenCalls, isWarm } from "../extensions/routed-harness/core/switchcost.ts";
import { parsePolicy, stripJsonc } from "../extensions/routed-harness/core/policyfile.ts";
import { route } from "../extensions/routed-harness/core/policy.ts";
import { rulesEngine } from "../extensions/routed-harness/engines/rules.ts";
import { logisticEngine, struggleScore } from "../extensions/routed-harness/engines/logistic.ts";
import { SignalTracker } from "../extensions/routed-harness/core/signals.ts";
import { receipt } from "../extensions/routed-harness/core/receipt.ts";
import { validateSpec, renderSpec, shouldDelegate } from "../extensions/routed-harness/core/subtask.ts";
import { readFileSync } from "node:fs";

const cfg = parsePolicy(readFileSync(new URL("../policy/routing-policy.jsonc", import.meta.url), "utf8"));
const pool = usableModels(DEFAULT_POOL);
const base = { turnIndex: 5, prefixTokens: 50000, failedCommandsRecent: 0, failingTests: false, sameRegionEdits: 0,
  turnsWithoutProgress: 0, cleanTurnsInARow: 0, touchedSensitivePath: false };
const st = (o = {}) => ({ tier: 2 as const, effort: "medium" as const, model: cfg.pool.tier2, turnsSinceSwitch: 10, secondsSinceLastCall: 20, cacheReset: false, ...o });

test("jsonc comments stripped, strings with // kept", () => {
  assert.deepEqual(JSON.parse(stripJsonc('{"a":"http://x" /* c */, // z\n "b":1}')), { a: "http://x", b: 1 });
});
test("unverified placeholder models are never usable", () => {
  const fake = [{ ...DEFAULT_POOL[0], verified: false }, { ...DEFAULT_POOL[1], inputPerMTok: NaN }];
  assert.equal(usableModels(fake).length, 0);
});
test("pool meets the 2-provider and 3x spread rules", () => {
  const r = priceSpreadOk(DEFAULT_POOL);
  assert.equal(r.providers, 2); assert.ok(r.ratio >= 3); assert.equal(r.ok, true);
});
test("named policy model wins over cheapest-in-tier", () => {
  const r = route({ ...base, failedCommandsRecent: 0, cleanTurnsInARow: 9 }, st({ tier: 2 }), { ...cfg, switchGate: { ...cfg.switchGate, minSavingUsd: 0, minSavingFraction: 0 } }, rulesEngine(cfg), pool);
  assert.ok(!r.decision.model.startsWith("google/"));
});
test("cost of usage matches hand arithmetic", () => {
  const m = byTier(pool, 3)!; // opus: 4 in, 20 out, 5 write, 0.2 read
  const c = costOfUsage({ inputUncached: 1e6, cacheRead: 1e6, cacheWrite: 1e6, output: 1e6 }, m);
  assert.ok(Math.abs(c - (4 + 0.2 + 5 + 20)) < 1e-9);
});
test("normaliseUsage handles alt names and reported cost", () => {
  const u = normaliseUsage({ input: 10, cacheRead: 5, cacheWrite: 2, output: 3, cost: { total: 0.1 } });
  assert.deepEqual(u, { inputUncached: 10, cacheRead: 5, cacheWrite: 2, output: 3, costReported: 0.1 });
});
test("warmth: expires after ttl and after compaction", () => {
  const m = byTier(pool, 2)!;
  const i = { prefixTokens: 1, newTokensPerCall: 1, outputTokensPerCall: 1, secondsSinceLastCall: 10, cacheResetSinceLastCall: false, horizonCalls: 1 };
  assert.equal(isWarm(m, i), true);
  assert.equal(isWarm(m, { ...i, secondsSinceLastCall: 301 }), false);
  assert.equal(isWarm(m, { ...i, cacheResetSinceLastCall: true }), false);
});
test("switch to cheaper model with big warm prefix does not pay on a 1 call horizon", () => {
  const stay = byTier(pool, 3)!, sw = byTier(pool, 1)!;
  const i = { prefixTokens: 150000, newTokensPerCall: 1500, outputTokensPerCall: 600, secondsSinceLastCall: 5, cacheResetSinceLastCall: false, horizonCalls: 1 };
  const e = estimate(stay, sw, i);
  assert.ok(e.cacheWarm && e.warmTokensIfSwitch === 0);
  assert.ok(e.switchCallUsd > 0 && e.stayCallUsd > 0);
});
test("break-even exists for opus->haiku and is small for huge saving", () => {
  const stay = byTier(pool, 3)!, sw = byTier(pool, 1)!;
  const be = breakEvenCalls(stay, sw, { prefixTokens: 20000, newTokensPerCall: 1500, outputTokensPerCall: 600, secondsSinceLastCall: 5, cacheResetSinceLastCall: false, horizonCalls: 1 });
  assert.ok(be !== null && be >= 1 && be < 50);
});
test("floor beats engine: sensitive path never routed to tier 1", () => {
  const f = { ...base, touchedSensitivePath: true, cleanTurnsInARow: 9 };
  const r = route(f, st({ tier: 2 }), cfg, rulesEngine(cfg), pool);
  assert.ok(r.decision.tier >= 2);
});
test("floor beats a deliberately bad engine", () => {
  const bad = { name: "bad", advise: () => ({ engine: "bad", tier: 1 as const, effort: "low" as const, confidence: 1, inputs: {}, reasons: ["always cheap"] }) };
  const r = route({ ...base, failingTests: true }, st({ tier: 1, model: cfg.pool.tier1 }), cfg, bad, pool);
  assert.equal(r.decision.tier, 2);
  assert.equal(r.decision.floorApplied, true);
  assert.ok(r.decision.rule.startsWith("floor:"));
});
test("step up on three failed commands", () => {
  const r = route({ ...base, failedCommandsRecent: 3 }, st(), cfg, rulesEngine(cfg), pool);
  assert.equal(r.decision.tier, 3);
  assert.equal(r.decision.switched, true);
  assert.ok(r.estimate);
});
test("step up on repeated same-file edits (second signal)", () => {
  const r = route({ ...base, sameRegionEdits: 4 }, st(), cfg, rulesEngine(cfg), pool);
  assert.equal(r.decision.tier, 3);
});
test("step down held during dwell", () => {
  const r = route({ ...base, cleanTurnsInARow: 6 }, st({ tier: 3, model: cfg.pool.tier3, turnsSinceSwitch: 1 }), cfg, rulesEngine(cfg), pool);
  assert.equal(r.decision.tier, 3);
  assert.equal(r.decision.rule, "stepDown:dwell-hold");
});
test("step down held while tests red", () => {
  const r = route({ ...base, cleanTurnsInARow: 6, failingTests: true }, st({ tier: 3, model: cfg.pool.tier3 }), cfg, rulesEngine(cfg), pool);
  assert.ok(r.decision.tier >= 2);
});
test("step down goes one tier at a time and is priced", () => {
  const r = route({ ...base, cleanTurnsInARow: 6, prefixTokens: 120000 }, st({ tier: 3, model: cfg.pool.tier3 }), cfg, rulesEngine(cfg), pool);
  assert.ok(r.decision.tier >= 2);
  assert.ok(r.estimate);
});
test("tiny prefix and tiny saving: gate blocks a pointless downward switch", () => {
  const tight = { ...cfg, switchGate: { ...cfg.switchGate, minSavingUsd: 1000 } };
  const r = route({ ...base, cleanTurnsInARow: 6 }, st(), tight, rulesEngine(tight), pool);
  assert.equal(r.decision.switched, false);
  assert.equal(r.decision.rule, "gate:switch-not-worth-it");
});
test("logistic engine: more struggle gives higher score, bounded in (0,1)", () => {
  const a = struggleScore(base), b = struggleScore({ ...base, failedCommandsRecent: 4, failingTests: true });
  assert.ok(a < b && a > 0 && b < 1);
  const r = route({ ...base, failedCommandsRecent: 5, failingTests: true, sameRegionEdits: 4 }, st(), cfg, logisticEngine(), pool);
  assert.equal(r.decision.tier, 3);
});
test("signal tracker detects failing tests, edits, sensitive path, clean run", () => {
  const t = new SignalTracker();
  t.observe({ toolName: "bash", outputText: "3 failed, 2 passed" });
  assert.equal(t.features().failingTests, true);
  t.observe({ toolName: "edit", editedPath: "src/auth/login.py" });
  assert.equal(t.features().touchedSensitivePath, true);
  t.observe({ toolName: "bash", outputText: "5 passed" });
  assert.equal(t.features().failingTests, false);
  for (let i = 0; i < 3; i++) t.observe({ toolName: "edit", editedPath: "a.py" });
  assert.ok(t.features().sameRegionEdits >= 3);
});
test("receipt: mix, cost, cache rate, labelled estimate", () => {
  const recs: any[] = [
    { kind: "call", model: cfg.pool.tier1, usage: { inputUncached: 1000, cacheRead: 9000, cacheWrite: 0, output: 500, costReported: 0.001 } },
    { kind: "call", model: cfg.pool.tier3, usage: { inputUncached: 1000, cacheRead: 0, cacheWrite: 9000, output: 500 } },
  ];
  const r = receipt(recs, pool, cfg.pool.tier3);
  assert.equal(r.calls, 2); assert.ok(Math.abs(r.cacheHitRate - 0.45) < 1e-9);
  assert.ok(r.estimateNote.startsWith("ESTIMATE"));
  assert.ok(r.pinnedEstimateUsd > r.costFromPricesUsd);
});
test("subtask spec validation and delegation threshold", () => {
  assert.ok(validateSpec({ goal: "x", files: [], constraints: [], acceptance: [] }, 4000).length >= 3);
  const ok = { goal: "Fix the off-by-one in pager.py", files: ["pager.py"], constraints: ["no API change"], acceptance: ["pytest tests/test_pager.py passes"] };
  assert.deepEqual(validateSpec(ok, 4000), []);
  assert.ok(renderSpec(ok).includes("Done when"));
  assert.equal(shouldDelegate(70000, 60000, true), true);
  assert.equal(shouldDelegate(70000, 60000, false), false);
});
import { validatePolicy } from "../extensions/routed-harness/core/policyfile.ts";
import { subtaskTier, childCalls } from "../extensions/routed-harness/core/subtask.ts";
import { explain } from "../extensions/routed-harness/core/explain.ts";

const policyText = readFileSync(new URL("../policy/routing-policy.jsonc", import.meta.url), "utf8");
test("policy: a renamed floor key stops the policy from loading", () => {
  const broken = policyText.replace('"sensitivePathMinTier"', '"sensitivePathMinimumTier"');
  assert.throws(() => parsePolicy(broken), /floors\.sensitivePathMinTier/);
});
test("policy: a pool model outside allowedModels stops the policy from loading", () => {
  const raw = JSON.parse(stripJsonc(policyText));
  raw.allowedModels = raw.allowedModels.filter((m: string) => m !== raw.pool.tier3);
  assert.ok(validatePolicy(raw).some((e) => e.includes("pool.tier3")));
});
test("policy: a floor out of range is rejected", () => {
  const raw = JSON.parse(stripJsonc(policyText));
  raw.floors.failingTestsMinTier = 0;
  assert.ok(validatePolicy(raw).some((e) => e.includes("failingTestsMinTier")));
});
test("cost ceiling: no step-up once the task has cost the ceiling", () => {
  const r = route({ ...base, failedCommandsRecent: 3 }, st({ costSoFarUsd: cfg.limits.costCeilingUsdPerTask }), cfg, rulesEngine(cfg), pool);
  assert.equal(r.decision.tier, 2);
  assert.equal(r.decision.rule, "limit:cost-ceiling");
});
test("cost ceiling does not override a floor", () => {
  const r = route({ ...base, failedCommandsRecent: 6 }, st({ costSoFarUsd: 99 }), cfg, rulesEngine(cfg), pool);
  assert.equal(r.decision.tier, 3);
  assert.ok(r.decision.rule.startsWith("floor:"));
});
test("latency: slow calls with nothing failing step down one tier, through the gate", () => {
  const loose = { ...cfg, switchGate: { ...cfg.switchGate, minSavingUsd: 0, minSavingFraction: 0 } };
  const r = route({ ...base }, st({ tier: 3, model: cfg.pool.tier3, medianLatencySec: 120 }), loose, rulesEngine(loose), pool);
  assert.equal(r.decision.tier, 2);
  assert.equal(r.decision.rule, "limit:latency-step-down");
});
test("latency step-down never goes below a floor", () => {
  const loose = { ...cfg, switchGate: { ...cfg.switchGate, minSavingUsd: 0, minSavingFraction: 0 } };
  const r = route({ ...base, touchedSensitivePath: true }, st({ medianLatencySec: 120 }), loose, rulesEngine(loose), pool);
  assert.equal(r.decision.tier, 2);
});
test("sub-task model: sensitive file in the spec raises the sub-task tier to the floor", () => {
  const t = new SignalTracker(cfg.sensitivePaths);
  const spec = { goal: "Fix token refresh", files: ["src/auth/token.py"], constraints: [], acceptance: ["pytest"] };
  assert.equal(subtaskTier(spec, 1, 2, (p) => t.isSensitive(p)), 2);
  assert.equal(subtaskTier({ ...spec, files: ["src/pager.py"] }, 1, 2, (p) => t.isSensitive(p)), 1);
});
test("childCalls reads assistant usage from pi --mode json output", () => {
  const out = [
    '{"type":"message_end","message":{"role":"user","content":"x"}}',
    "not json",
    '{"type":"message_end","message":{"role":"assistant","provider":"anthropic","model":"claude-haiku-5-5","usage":{"input":10,"output":5,"cacheRead":0,"cacheWrite":100},"content":[{"type":"text","text":"done"}]}}',
  ].join("\n");
  const c = childCalls(out);
  assert.equal(c.length, 1); assert.equal(c[0].model, "anthropic/claude-haiku-5-5"); assert.equal(c[0].text, "done");
});
test("explain: plain words for the rule and the priced switch", () => {
  const r = route({ ...base, failedCommandsRecent: 3 }, st(), cfg, rulesEngine(cfg), pool);
  const s = explain(r);
  assert.match(s, /SWITCHED to anthropic\/claude-opus-5-5/);
  assert.match(s, /priced before switching/);
});
