# MEMO

To: VP of Engineering, Copperline. From: Mahlet Wondwosen, tooling team.

**Recommendation.** TODO after the runs: one sentence, the answer the results support (ship routing, ship it only
for some work, or do not ship it). If Best did not save money at equal pass rate, say that routing does not pay for us.

**What routing saved and what it cost, on the shared held-out tasks.** TODO from RESULTS.md: tasks passed by A
(Opus pinned), B (cheapest pinned) and Best (routed), out of N; cost per passed task for each; the tasks Best failed
that A passed; how many switches happened and whether each landed.

**What an engineer will see.** One line per decision in the trace file; `/route` explains the last three decisions in
plain words (which model, which rule, what staying versus switching would have cost); a receipt at the end of each
task with the model mix, cost, cache hit rate and an estimate, clearly labelled, of the cost had the session stayed on
Opus.

**How to turn it off.** `/route off` in a session pins it to Opus and stops all switching; `ROUTED_HARNESS_OFF=1`
starts Pi with routing off; removing the plugin from `~/.pi/agent/extensions` removes it entirely. The rules are in
one file, `policy/routing-policy.jsonc`, explained in POLICY.md.

**What I am least sure of.** TODO: the weakest claim in CLAIMS.md and why.
