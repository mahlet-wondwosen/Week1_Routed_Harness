# CLAIMS

Each claim states what supports it and how strong that evidence is. Claims without a run behind them are marked.

| Claim | Evidence | Strength |
|---|---|---|
| Floors cannot be bypassed by an engine | `test/core.test.ts` (floor beats a deliberately bad engine) | Unit test, strong for the logic |
| A switch is priced before it happens and the estimate is logged | `decision` records carry `estimate`; unit tests on `switchcost.ts` | Logic tested; real-run logging unverified |
| Switching to a cheaper model can be a net loss on a long warm prefix | `breakEvenCalls` unit test and arithmetic in `switchcost.ts` | Arithmetic from published prices |
| Best is cheaper than A on the held-out set | RESULTS.md | TODO, no runs yet. Do not claim before RESULTS.md has numbers |
| Best resolves as many tasks as A | RESULTS.md | TODO, no runs yet |
| A model change takes effect at the next call | `runs/probe/*.jsonl` | TODO, not yet run |
