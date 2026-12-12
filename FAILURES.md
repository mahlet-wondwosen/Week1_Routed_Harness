# FAILURES

Every failure of the plugin seen in the held-out runs (and tuning runs, marked as such), each matched to a scenario in
PREDICTIONS.md where one fits. A failure here is something the plugin did wrong: a switch that did not land, an
estimate far from reported usage, a floor that did not hold, a step-down that cost a task, a sub-task that lost
needed context, a crash. A task Best failed only because the model could not solve it is listed in RESULTS.md, not
here, unless a routing decision contributed.

Where to look: `grep -c switchDidNotTakeEffect runs/BEST -r`, decisions with `rule` and `estimate` in
`traces/BEST/<task>.jsonl`, `subtask` records, trials with no `loaded` record.

| Task | What the trace shows | Matches scenario (PREDICTIONS.md) | What would catch it |
|---|---|---|---|
| TODO | no runs yet | | |

## Brier score
For each scenario in PREDICTIONS.md: outcome 1 if it happened in my runs, else 0. Brier = mean of (p - outcome)^2.
TODO after the runs, with the misses explained.
