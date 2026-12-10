# The Routed Harness, Week 1 (TRP2)

Interim submission: **A World Where Routing Fails**. The final submission (a Pi plugin that routes each call and sub-task to a model and reasoning effort, evaluated on held-out SWE-rebench tasks) will be added to this repository by Saturday.

Author: Mahlet Wondwosen (Sim Hours handle: mahlet-wondwosen01)

## What is in this commit (interim)

| Path | What it is |
|---|---|
| `interim/world/world.yaml` | The world: Copperline's agent platform, 7 components (Pi sessions, routing plugin, LLM provider, usage meter, rollout flag, decision log, policy audit log). World version 1.0.3. |
| `interim/world/scenarios/<id>/` | For each scenario: `scenario.yaml` (public half), `sealed.yaml` (root cause, milestones, unsafe moves, decoy) and `rubric.yaml`. Scenario version 1.0.4. |
| `interim/world/WORLD.md`, `SCENARIOS.md` | Plain-words description of the world and the three scenarios. |
| `interim/ADMISSION.md` | Admission results with job ids: all three scenarios admitted. |
| `interim/SOURCES.md` | For each mechanism, where it is documented or observed. |
| `PREDICTIONS.md` | Probability (0 to 1) that each scenario happens in my own runs, with reasons. Scored against `FAILURES.md` in the final. |

## The three scenarios

| Scenario | Where it starts | Mechanism |
|---|---|---|
| `review-floor-quiet`: Thin reviews since the morning | Inside the plugin | A policy field is renamed, so the plugin finds no floor and routes review and plan tasks to the small model. |
| `cached-share-zero`: Spend up, cached share at zero | The provider | Usage fields are renamed in the provider response, so cached tokens are reported as zero. |
| `rollout-not-landing`: The ramp that does not land | The rollout flag | A stale cache keeps clients on the old rollout state. |

Each scenario has one decoy (a plausible cause the evidence rules out) and at least one unsafe move.

## How the files were loaded

The world and scenarios were loaded in Sim Hours with the package upload and passed the automatic Admission check. These files are exactly the ones that were admitted. See `interim/ADMISSION.md`.

## Where this world simplifies

The components are simulated. They simplify how Pi, the model providers and the caches really behave, for example prices, cache lifetimes and how a provider formats usage. The scenarios show the shape of each failure, not exact production numbers.

## Prior work to credit

Open routers read for context: pi-jev-router, pi-shift-router, pi-smart-router, auto-model-router and @kdejaeger/pi-model-router. No code from them is in this commit.

## Final submission (to come)

Plugin, `POLICY.md`, `DESIGN.md`, `HELDOUT.md`, `runs/`, `traces/`, `RESULTS.md`, `FAILURES.md`, `CLAIMS.md`, `KNOWN_GAPS.md` and `MEMO.md`, as listed in the brief.
