# CLAIMS

Each claim with its confidence and the file behind it. Nothing here reaches beyond the held-out runs; rows marked
PENDING have no run behind them yet and are not claimed.

| Claim | Evidence | Confidence |
|---|---|---|
| No engine and no task text can route below a floor | `core/policy.ts` (floors applied after engine and limits); `test/core.test.ts` "floor beats a deliberately bad engine", "cost ceiling does not override a floor", "latency step-down never goes below a floor" | High for the logic; engines read session counts only, never task text |
| A policy file with a missing, renamed or out-of-range rule does not load | `core/policyfile.ts` `validatePolicy`; tests "a renamed floor key...", "a floor out of range..." | High |
| Engines swap without touching the policy | `engine` key / `ROUTED_HARNESS_ENGINE`; both engines implement `Engine` in `core/types.ts` | High |
| Every model switch is priced before it happens and the estimate is logged | `core/policy.ts` computes `estimate` whenever the target differs; `decision` records in `traces/BEST/` | High for the code; PENDING for real runs |
| The plugin never rewrites the outgoing request outside sub-tasks | `index.ts`: `before_provider_request` handler returns nothing; adapter test asserts it | High |
| A model change made in `turn_start` takes effect at that turn's request in Pi 1.10.0 | Pi source cited in DESIGN.md; `switchDidNotTakeEffect` count in `runs/BEST` | Medium (source reading) until the Best runs; PENDING |
| On a warm 60k-token prefix, Opus -> Sonnet costs more for the next 9 calls | `core/switchcost.ts` with the `core/pricing.ts` table (DESIGN.md table) | Arithmetic from the table; holds only if the table's prices are right |
| Best costs less than A on the held-out set | RESULTS.md | PENDING |
| Best passes as many held-out tasks as A | RESULTS.md | PENDING |
| Switch estimates match reported usage | `traces/BEST/*.jsonl` (`estimate` next to `reportedUsage`) | PENDING |
