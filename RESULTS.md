# RESULTS

A, B and Best on the shared held-out ids in HELDOUT.md, and nothing else. The table between the markers is generated
by `node --import tsx scripts/summarise.ts` from `runs/` only; do not edit it by hand. Failed and errored runs are
counted, not dropped.

Configurations: A = Pi 1.10.0 pinned to `anthropic/claude-opus-5-5` at default effort. B = Pi pinned to
`google/gemini-2.5-flash-lite` (cheapest in the pool). Best = Pi + Routed Harness, `rules` engine, policy version 2.

<!-- BEGIN GENERATED: scripts/summarise.ts -->
No runs yet.
<!-- END GENERATED -->

How each figure is computed: see the header of `scripts/summarise.ts` (passed = verifier reward >= 1; cost = cost Pi
reported per call, split into cache read, cache write, uncached input and output, plus sub-task child calls; cache hit
rate = cache-read tokens / all input tokens; latency = per LLM call from the Pi session; wall-clock = Harbor
agent_execution; switches = consecutive calls on different models). Per-task figures: `results/per_task.csv`.

## Where Best did worse than A
TODO after the runs, task by task, from the per-task table above.

## Did model changes land?
TODO after the runs: number of `switchDidNotTakeEffect` notes in `runs/BEST` (expected 0, see DESIGN.md).
