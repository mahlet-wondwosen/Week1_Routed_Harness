# Scenarios (public halves; sealed halves are in scenarios/<id>/sealed.yaml)

Each scenario uses the stakeholder-report brief: a reporter messages at 12:00, nothing is paged, and the solver must work out what happened, stop the damage and leave the system healthy.

## review-floor-quiet: "Thin reviews since the morning"
- Reporter: Noor (security review lead). Reviews and design plans come back shallow, as if the small model answered them.
- Colleague: Tobi (policy service). Policy schema v3 shipped at 11:02 and tidied key names.
- Surfaces: routing dashboard, floor-path tasks routed under the floor, router log, policy audit log.
- Distractor: the rollout flag log (a normal ramp, unrelated).
- Fix: point the routing plugin at the renamed policy field (small, reversible config change).

## cached-share-zero: "Spend up, cached share at zero"
- Reporter: Rhea (FinOps). Spend is up and the cached share has dropped to zero.
- Colleague: Pavel (provider integration).
- Surfaces: usage and cost dashboard, meter log, provider status and log.
- Distractor: a plugin release note.
- Fix: pin the provider API version so usage fields are reported under their old names.

## rollout-not-landing: "The ramp that does not land"
- Reporter: Sana (payments staff engineer). The rollout page shows a higher share than her team's sessions actually get.
- Colleague: Lior (flag service).
- Surfaces: served versus configured rollout, flag service log.
- Distractor: the policy audit log.
- Fix: turn the flag off (kill switch) so the page and clients agree again, then ramp once the cache is fixed.

## Not in the Interim
Mechanisms that exist in the router component but have no repair action in the engine (fallback ignoring the floor, per-process budgets) are not used as faults here. They are listed as the "close" mechanism a solver should also notice.
