# DESIGN

## Shape
`core/` and `engines/` are plain TypeScript with no Pi imports. `index.ts` is the only file that touches Pi, and it
does three things: it turns Pi events into session features, calls `route()`, and applies the answer with
`pi.setModel()` and `pi.setThinkingLevel()`. It never edits messages, the system prompt or the outgoing payload
(`before_provider_request` is observed only, to time the call). The policy is data (`policy/routing-policy.jsonc`).

## Engines and their interface
`Engine.advise(features, current) -> { engine, tier, effort, confidence, inputs, reasons }` (`core/types.ts`).
`features` are counts from the session: failed commands and same-file edits in the last 8 tool results, tests
failing, turns without progress, clean results in a row, sensitive path touched, prefix tokens.
- `rules`: thresholds from the policy file; up one tier on any step-up signal, down one tier after the clean run.
- `logistic`: a logistic "struggling" score over the same features; up above 0.65, down below 0.2. Weights are set by
  hand, not trained (KNOWN_GAPS.md).
Neither calls an LLM. The engine is chosen by `engine` in the policy file or `ROUTED_HARNESS_ENGINE`; swapping it
changes no rule. `route()` (`core/policy.ts`) applies, in order: the engine's advice, the cost ceiling, the latency
step-down, the step-down rule, the floors, the allowed-model check, the switch price and the gate. Floors come after
the engine and the limits, so nothing can route under them (unit tests use an engine that always says tier 1).

## Levels of routing and the context each receives
| Level | When | Context the work receives | What it costs |
|---|---|---|---|
| Per LLM call | every `turn_start` | Pi's own full history, unchanged by the plugin. After a switch Pi drops the earlier model's thinking blocks (see below) | the new model writes the whole prefix to its cache once: prefix x cache-write price |
| Sub-task | the `delegate_subtask` tool (or `/subtask`), when the parent prefix is at least 60k tokens | only the rendered spec: goal, files, constraints, acceptance checks, notes (at most 4,000 chars). No history, no thinking | a fresh child `pi -p --no-session` (routing off inside it): its own cold prompt, roughly Pi's system prompt + spec, priced and logged per call in the `subtask` record and counted in the receipt |

The spec carries `notes` so the parent can pass what it already learned (where the bug is, what failed) and the child
does not rediscover it. The child's final text is the tool result the parent sees.

## Switch-cost model (`core/switchcost.ts`)
For the current model (stay) and the candidate (switch), the cost of the next H = 8 calls is summed. Call 1: if
staying with a warm cache, the prefix is read at the cache-read price; if switching, or the cache is cold, the
prefix is written at the cache-write price. Every call adds 1,500 new input tokens and 600 output tokens (policy
constants), which are written to the cache once and read afterwards. "Warm" means the last call was less than the
provider's cache lifetime ago (300 s for Anthropic) and no compaction happened since. Prices come from
`core/pricing.ts`, including the write premium. The `decision` record logs both estimates; the next `call` record logs
the input, cache-read, cache-write and output tokens and the cost Pi reports, so `traces/BEST/` pairs each estimate
with what happened.

**When a switch pays** (from the price table, 1,500 new and 600 output tokens per call):

| Move | Prefix | Cache | Next call: stay / switch | Switch pays back after |
|---|---|---|---|---|
| Opus -> Sonnet | 60k | warm | $0.030 / $0.159 | 9 calls |
| Opus -> Sonnet | 120k | warm | $0.042 / $0.309 | 13 calls |
| Opus -> Sonnet | 60k | cold (idle > 5 min, compaction) | $0.318 / $0.159 | 1 call |
| Sonnet -> Haiku | 60k | warm | $0.015 / $0.008 | 1 call |

So with these prices a step down between the two upper tiers on a long warm session costs money for 9 to 13 calls,
and the gate blocks it over an 8-call horizon; a step down to Haiku pays at once because the Haiku row is about 20x
cheaper than Sonnet (verify that row, KNOWN_GAPS.md). Cold moments (after an idle gap, after compaction, at a
sub-task) are where switching is cheap.

## What a switch loses
The warm cache (the next call pays the write premium on the whole prefix), and the previous model's reasoning: Pi
drops thinking blocks produced by another model, re-wraps that model's text blocks, and normalises tool-call ids
(`pi-ai/dist/api/transform-messages.js`, "Thinking from another model is dropped"). The new model sees what the old
one did and said, not why. Cross-provider moves also change how tools and reasoning are serialised; this policy keeps in-run moves within Anthropic, and Gemini appears only as
configuration B. Changing effort only: Anthropic documents that changing thinking parameters can invalidate cached
message blocks; the `decision` record marks `effortOnlyChange` so its cache effect can be read from the next `call`.

## Compaction
`session_compact` sets `cacheReset`; the next decision prices staying as cold, which makes a switch at that point
cheap. A `compaction` record is written. The plugin does not trigger, cancel or customise compaction.

## Does a model change take effect at the next LLM call?
**Yes in Pi 1.10.0, read from its source, and checked again in every Best run.** `pi.setModel()` sets
`agent.state.model` (`dist/core/agent-session.js`, `setModel`), and before every provider request Pi's
`prepareRequest` hook returns `model: this.agent.state.model` and `thinkingLevel: this.agent.state.thinkingLevel`
(`_installAgentRequestProjection`), which `pi-agent-core`'s loop uses for that request (`agent-loop.js`). So a
`setModel` made in `turn_start` applies to that turn's request, even across providers (the API key is looked up
per request from the model's provider). This supersedes the third-party claim I had planned around (that the model is
fixed per run, so the request had to be rewritten); the earlier payload rewrite was removed. Tests: (1) reading the
source above; (2) `test/adapter.test.ts` checks the wiring; (3) in Harbor, every `call` record logs the model the
provider reported next to the model the router asked for, and a `switchDidNotTakeEffect` note is written if they
differ. The count of those notes in `runs/BEST` is the result (RESULTS.md). `scripts/probe_model_change.sh` is the
standalone probe for anyone repeating this outside Harbor.

## Harbor
`harbor_agent/routed_pi.py` subclasses Harbor 0.28.0's `Pi` agent: after the normal install it copies the plugin to
`~/.pi/agent/extensions/routed-harness/` and the policy to `~/.pi/agent/policy/`, where Pi auto-discovers them. The
first trace record of every session is `loaded` (Pi version, policy version, engine, host, and whether
`/logs/agent` exists); `ROUTED_HARNESS_TRACE_DIR=/logs/agent/routed-harness` puts traces and receipts in the trial's
agent logs, which Harbor copies to `runs/BEST/`.

## Rejected alternatives
- An LLM judge as the engine: costs tokens every call, can be moved by task text, and hides its reasons.
- Rewriting the payload model in `before_provider_request`: unnecessary in 1.10.0 and breaks the rule of not
  touching the request outside sub-tasks.
- Switching on every engine change with no gate: on long warm prefixes each switch costs more than it saves.
