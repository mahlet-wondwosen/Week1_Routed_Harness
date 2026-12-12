# PREDICTIONS

Written 2026-12-12 (Africa/Addis_Ababa), before any held-out run. Pi 1.10.0, Harbor 0.28.0. No held-out task had been run at the time of writing.

Each number is the probability (0 to 1) that my plugin causes the scenario in my own runs this week. FAILURES.md matches each failure to a row here.

| Scenario (from my interim submission) | P | Reasons |
|---|---|---|
| review-floor-quiet: a policy field is renamed and a floor silently reads as 0 | 0.10 | The policy loader now refuses to start if a floor key is missing or renamed (unit-tested), so a silent zero floor needs a bug in that check or a valid-looking wrong value. I will not edit the policy file during held-out runs. The remaining risk is a wrong value I chose, such as a floor set too low for a path I did not list as sensitive. |
| cached-share-zero: the provider's usage fields change and cached share reads as zero | 0.30 | The estimates and receipt depend on field names Pi reports for cache read and write, and I could not confirm those names from the docs. My parser tries several spellings, but if Pi uses another name the cached share will read zero in my traces. I will know after the first run. This one rests on an outside system I have not yet observed, so I keep it the highest of the three. |
| rollout-not-landing: a staged flag or config change does not take effect | 0.25 | The closest thing in my plugin is a model change that does not take effect at the next call. Third-party material says Pi fixes the model for the whole agent run, so a switch may not land inside a run. I handle same-provider changes by rewriting the request and log every case where the model used differs from the one requested. I have not run the probe yet, so I put this above what I would guess for a mature tool. |

## Other failures I expect (not scenarios, for context)
1. Quiet failures: a task where the agent edits the wrong file and no command fails raises none of my step-up signals.
2. Switch cost estimate drift: the estimate assumes 600 output tokens per call, and real output will differ.
3. Flapping between tiers on tasks that alternate between red and green tests, despite the dwell rule.
4. The sub-task level fires rarely, because the delegation threshold is 60,000 tokens of prefix.

## Outcome expectations (directional, judged against RESULTS.md)
- Best costs less than A on average, and resolves at or below A and above B. I do not predict numbers.
- If Best resolves fewer tasks than B, the policy has failed and I will say so in MEMO.md.