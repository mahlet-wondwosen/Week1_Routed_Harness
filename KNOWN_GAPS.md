# KNOWN GAPS

Written so the gaps are disclosed before anyone has to find them.

1. **Pi integration (`index.ts`) was never executed against real Pi** by the author of the code. The authoring environment had
   no network and Pi was not installed. Event names and method signatures come from reading the docs. Only `core/` and
   `engines/` are tested.
2. **Model-change timing is unverified** until `scripts/probe_model_change.sh` has been run (see DESIGN.md).
3. **Second provider (Google gemini-2.5-flash-lite)** uses input price as cache write price (none listed) and ignores explicit cache storage cost. Cross-provider switching inside one run is not supported; in-run routing uses the Anthropic tiers.
4. **Logistic engine weights are hand-set**, not trained on tuning traces.
5. **Prices** for Anthropic models were read from the public pricing page at authoring time and can change. The Haiku row
   uses the up-to-100K-token tier; above that the prices differ and the table does not switch.
6. **Expected tokens per call are constants** in the policy (1500 new, 600 output), not learned.
7. **Receipt counterfactual** (cost if pinned to A) reprices the same tokens. It is an estimate.
8. **No results are in this repository until the author runs A, B and Best.** RESULTS.md contains no numbers on purpose.
9. **Signals are text heuristics** (regular expressions on tool output) and will miss quiet failures (see PREDICTIONS.md item 1).
