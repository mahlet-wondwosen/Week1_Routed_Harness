# KNOWN GAPS

Written so the gaps are disclosed before anyone has to find them. Update after the held-out runs.

1. **Pi adapter not yet run end to end against a real model.** Real Pi 1.10.0 loads the plugin (a `loaded` and a
   `start` record were written on the author's machine with no credentials configured, so `setModel` returned false).
   Event names and method signatures were checked against Pi 1.10.0's `docs/extensions.md` and compiled source, and
   `test/adapter.test.ts` drives `index.ts` with a stand-in API. The first real evidence will be the Best runs.
2. **Model-change timing is established from Pi's source, not from a recorded probe run.** DESIGN.md gives the code
   path. The Best traces are the empirical check (`switchDidNotTakeEffect` notes); `scripts/probe_model_change.sh` has
   not been run.
3. **Prices are a hand-copied table** (`core/pricing.ts`). The Haiku 5.5 row ($0.10 in / $0.50 out) is about 20x
   cheaper than Sonnet and decides every switch-to-Haiku estimate; it uses the up-to-100K-token tier and the table does
   not switch tiers above that. Gemini 2.5 Flash-Lite has no separate cache-write price (input price used) and its
   explicit cache storage charge is not modelled. Reported figures in RESULTS.md use the cost Pi reports, not this
   table, except where Pi reported none (`repriced_calls` in `results/per_task.csv`).
4. **Second provider is only configuration B.** In-run routing stays within Anthropic; Gemini is in the pool to meet
   the two-provider rule and as the cheapest pinned baseline.
5. **Logistic engine weights are set by hand**, not fitted on tuning traces. Best uses the `rules` engine.
6. **Expected tokens per call are constants** in the policy (1,500 new input, 600 output), so the horizon estimate
   drifts from reported usage on calls that are much larger or smaller.
7. **Receipt counterfactual** ("if pinned to A") reprices the same tokens at A's prices. It is an estimate: A might
   take a different number of calls.
8. **Signals are text heuristics** on tool output (regular expressions for failures and passing tests). A quiet
   failure, such as editing the wrong file with no error, raises no signal.
9. **Sensitive-path floor uses substring matching** on paths seen in the last 8 tool results, including reads. It can
   over-trigger (e.g. `author.py` contains `auth`) and it lapses 8 tool results after the last sensitive path.
10. **Sub-task level depends on the model choosing the `delegate_subtask` tool** and on a prefix of at least 60k tokens,
    so it may fire rarely or never in the held-out runs. Best also exposes one more tool than A and B.
11. **Pi's own cache warming is not modelled.** Pi 1.10.0 can refresh a provider cache when idle
    (`cache_warming_decision`, `usage` entries of kind `cache_warm`). The switch model assumes a cache is cold after
    5 minutes idle; the summariser counts cache-warm costs in the totals.
12. **Harbor adapter assumes Pi's default config dir.** If a run uses a custom base URL or MCP servers, Harbor sets
    `PI_CODING_AGENT_DIR=/tmp/harbor-pi-agent` and the plugin copied to `~/.pi/agent` would not be discovered; the
    absence of a `loaded` record in a trial would show it.
13. **Latency per call (summariser) is measured from Pi session entry timestamps** (previous entry to assistant
    entry), the same way for A, B and Best. The plugin's own `latencyMs` (request start to message end) is logged
    for Best only.
14. **No results yet.** RESULTS.md, FAILURES.md, CLAIMS.md rows about outcomes and MEMO.md wait for the runs.
