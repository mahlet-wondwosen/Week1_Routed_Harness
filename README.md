# Routed Harness: a cache-aware router for Pi

A Pi extension that chooses the model and reasoning effort per call, prices every switch before it happens, and is easy to
read and to turn off.

## Install and run
```bash
npm install                      # tsx only, for tests
npm test                         # 20 unit tests for core/ and engines/ (no Pi needed)
pi -e ./extensions/routed-harness/index.ts      # use it interactively; /route explains, /route off stops it
```
Pinned versions (fill in from your install, and keep these in sync with `runs/`):
- Pi: `@earendil-works/pi-coding-agent` 1.10.0 (`pi --version` on the author's machine, 2026-12-12)
- Harbor: 0.28.0 (`harbor --version`), built-in agent `-a pi`. Extension loading kwarg: see `harbor agent schema pi` and RUNNING.md

## Layout
| Path | What |
|---|---|
| `policy/routing-policy.jsonc` | the policy (floors, step-up, step-down, switch gate) |
| `extensions/routed-harness/core` | pricing, switch cost, policy, signals, trace, receipt, sub-task spec |
| `extensions/routed-harness/engines` | `rules` and `logistic` engines, no LLM |
| `extensions/routed-harness/index.ts` | Pi adapter (not run against real Pi by its author, see KNOWN_GAPS.md) |
| `scripts/` | A/B/Best runner, model-change probe |
| `POLICY.md DESIGN.md PREDICTIONS.md HELDOUT.md RESULTS.md FAILURES.md CLAIMS.md KNOWN_GAPS.md MEMO.md` | the write-up |

## Order of work
1. Fill the second provider in `core/pricing.ts`, pin versions above.
2. Commit `PREDICTIONS.md`. Then, and only then, run held-out tasks.
3. Run `scripts/probe_model_change.sh`, paste the result in DESIGN.md.
4. Put the ids in `HELDOUT.md`, run `scripts/run_config.sh A|B|BEST`, copy outputs to `runs/` and `traces/`.
5. Fill RESULTS.md, FAILURES.md, CLAIMS.md, MEMO.md from the real outputs.

## Related routers
pi-jev-router, pi-shift-router, pi-smart-router, auto-model-router, @kdejaeger/pi-model-router, pi-auto-model, pi-model-staging.
This repo is not derived from their code; it differs by pricing each switch against the cache and logging it.