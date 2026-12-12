# POLICY (version 2)

The rules live in one file, `policy/routing-policy.jsonc`. This page says the same thing in plain words. An engine
only suggests a model and effort. The rules below decide, and they run after the engine, so no engine (and no text
in a task) can push the router below a minimum.

If the policy file is missing a rule, has a renamed rule, or has a value out of range, Pi refuses to load the
plugin and says which rule is wrong. A rule can never silently read as zero.

## Models
- **Allowed models:** Claude Haiku 5.5 (tier 1, cheapest), Claude Sonnet 5.5 (tier 2), Claude Opus 5.5 (tier 3).
  Nothing else is ever chosen. Every tier and the "off" model must be on this list or the file does not load.
- **Start:** every task starts on tier 2 at medium effort.
- **Off:** `/route off` puts the session on Claude Opus 5.5 and keeps it there until `/route on`.

## Limits per task
- **Cost ceiling: $3.00.** Once a task has cost that much, the router will not move up a tier any more. The
  minimums below still apply.
- **Latency target: 60 seconds** median per call. If calls are slower than that and nothing is failing, the router
  steps down one tier (still subject to the step-down rule and the minimums).

## Minimums (floors), applied last
- **Sensitive work:** a file whose path contains `auth`, `payment`, `migration`, `.env`, `secret`, `Dockerfile` or
  `.github/` (any case) and was read or edited in the last 8 tool results: never below tier 2.
- **Tests failing:** never below tier 2, and effort at least medium.
- **Repeated failures:** 6 or more failed commands in the last 8 tool results: tier 3.

## When to step up (any one, one tier at a time, effort up one step)
- 3 or more failed commands in the last 8 tool results
- 4 or more edits to the same file in the last 8 tool results
- 6 or more tool results in a row without progress (no edit, no passing test)

## When to step down (all of these)
5 clean tool results in a row, tests not failing, at least 4 calls since the last switch; one tier at a time,
effort low.

## When not to switch
Before any switch the router prices the next 8 calls two ways, staying and switching, from the current prefix size,
whether the cache is still warm (5 minutes for Anthropic; a compaction counts as cold) and the price table, including
the extra price of writing a new cache. A voluntary **step down** is cancelled unless it saves at least $0.002
**and** at least 10% over those 8 calls. Step-ups and moves forced by a minimum are priced and logged but never
cancelled, because they are about getting the task right, not about cost.

## Sub-tasks
The agent may hand a narrow piece of work to a fresh agent that sees only a written spec (goal, files, constraints,
checks, notes), never the conversation. The router allows it only when the conversation is already at least 60,000
tokens long. The sub-task runs on tier 1, or tier 2 if its spec names a sensitive file. Specs are limited to 4,000
characters.

## Compaction
When Pi compacts the conversation, the router treats the provider cache as gone and prices the next call cold.

## Switching it off
`/route off` (pins to Claude Opus 5.5 at the session's original effort) or start Pi with `ROUTED_HARNESS_OFF=1`.
