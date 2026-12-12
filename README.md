# Routed Harness: a cache-aware router for Pi

A Pi plugin that picks the model and reasoning effort for every LLM call and for sub-tasks handed to a fresh
context, prices every switch against the warm cache before making it, explains itself (`/route`) and turns off with
one command (`/route off`). Written for Copperline's tooling team; the evaluation is on the programme's shared
SWE-rebench held-out tasks.

## Pinned platform
| Component | Version | How it was checked |
|---|---|---|
| Pi | `@earendil-works/pi-coding-agent` **1.10.0** | `pi --version`; the Harbor runs install the same version (`--ak version=1.10.0`) |
| Harbor | **0.28.0** | `harbor --version` |
| Agent adapter | A and B: Harbor's built-in `pi` agent. Best: `harbor_agent/routed_pi.py:RoutedPi`, a subclass of the built-in agent that also installs this plugin | `harbor agent schema pi` shows no extension option, hence the subclass |
| Node (tests) | 24.x | `node --version` |

## Install
```bash
npm install                                    # tsx, for the tests only
npm test                                       # 33 tests: core, engines, the Pi adapter against a stand-in API, the summariser
pi install "$PWD"                              # installs the plugin into Pi 1.10.0 (package.json "pi.extensions")
```
For a one-off session without installing: `pi -e ./extensions/routed-harness/index.ts`. Run Pi inside a container,
not on a machine holding your own credentials (Pi has no permission prompts and plugins run with full access).
In a session: `/route` explains the last decisions, `/route receipt` prints the receipt, `/route status`,
`/route off` pins the session to one model (`policy.off.pinModel`) and stops routing, `/route on` resumes.
`ROUTED_HARNESS_OFF=1` starts Pi with routing off.

## Run a configuration through Harbor
```bash
export DATASET=<SWE-rebench dataset name@version from the programme>
export ANTHROPIC_API_KEY=...  GEMINI_API_KEY=...      # Harbor passes provider keys into the task containers
scripts/run_config.sh A    HELDOUT.md   # Pi pinned to MODEL_A (default anthropic/claude-opus-5-5), default effort
scripts/run_config.sh B    HELDOUT.md   # Pi pinned to MODEL_B (default google/gemini-2.5-flash-lite), the cheapest in the pool
scripts/run_config.sh BEST HELDOUT.md   # Pi + this plugin, rules engine
node --import tsx scripts/summarise.ts  # writes traces/BEST/, results/per_task.csv and the table in RESULTS.md
```
Each configuration is one Harbor job over every id in the file; output goes to `runs/<CFG>/`. Pi runs only inside
Harbor's task containers. Needs Docker with at least 4 GB of memory and about 30 GB of disk.

## Layout
| Path | What |
|---|---|
| `policy/routing-policy.jsonc` | the policy (version 2): allowed models, limits, floors, step-up, step-down, switch gate |
| `extensions/routed-harness/core/` | pricing, switch cost, policy, signals, trace, receipt, `/route` text, sub-task spec |
| `extensions/routed-harness/engines/` | `rules` and `logistic` engines, neither calls an LLM |
| `extensions/routed-harness/index.ts` | the Pi adapter: events in, `setModel`/`setThinkingLevel` out, traces |
| `harbor_agent/routed_pi.py` | Harbor agent for Best |
| `scripts/` | `run_config.sh`, `summarise.ts`, the model-change probe |
| `runs/`, `traces/`, `results/` | Harbor output, per-decision traces, per-task figures |
| `POLICY.md DESIGN.md HELDOUT.md RESULTS.md PREDICTIONS.md FAILURES.md CLAIMS.md KNOWN_GAPS.md MEMO.md` | the write-up |
| `interim/` | the interim Sim Hours world and scenarios |

## Credit and what is mine
All code in this repository was written for this project (with coding agents, reviewed by me); none is copied or
forked. I read these routers for ideas and they shaped the design: pi-jev-router 0.5.0 (once-per-session routing, the
baseline this improves on), pi-shift-router, pi-smart-router, auto-model-router, @kdejaeger/pi-model-router,
pi-auto-model, pi-model-staging. `harbor_agent/routed_pi.py` subclasses Harbor's own `Pi` agent (Harbor 0.28.0) and
adds only the plugin install step. This repo differs from the routers above by pricing each switch against the cache
before making it, keeping the policy in one file separate from the engines, routing sub-tasks, and logging every
decision with its estimate and the usage the provider reported.
