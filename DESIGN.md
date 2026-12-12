# DESIGN (two pages at most)

## Architecture
`core/` and `engines/` are plain TypeScript with no Pi imports and carry the unit tests (`npm test`, 20 tests). `index.ts` is the
only file that touches Pi. Policy is data (`policy/routing-policy.jsonc`); engines only advise.

- **Engines (swappable, `routerEngine` in policy):** `rules` (thresholds, no LLM) and `logistic` (a hand-set logistic score of
  "struggling", no LLM, weights NOT trained, see KNOWN_GAPS.md). Both implement `Engine.advise(features, current)`.
- **Policy layer:** step-down rule, floors applied after the engine, switch pricing, gate. See POLICY.md.
- **Switch economics:** `core/switchcost.ts` prices staying versus switching over a horizon, from the prefix size, cache warmth
  (provider lifetime and compaction resets) and the price table including the cache write premium. The estimate and the
  usage the provider later reports are written to the same JSONL trace, so each estimate can be compared with what happened.
- **Two levels:** per call (every turn), and sub-tasks (`/subtask`) where a written spec (goal, files, constraints, acceptance
  checks) is rendered and run by a child `pi -p --no-session` on the sub-task model, so the child starts with a fresh context
  and carries none of the parent's prefix.
- **Context integrity:** compaction raises `cacheReset`, so the next call is priced as cold. Nothing in the router rewrites or
  drops messages; it never edits the conversation, only the model and reasoning effort on outgoing requests.
- **Operator surface:** `/route` explains the last decision, `/route off|on|status|receipt`, an end-of-run receipt (model mix,
  cost reported and repriced, cache hit rate, an estimate of the cost had the session stayed on configuration A's model,
  labelled as an estimate), and JSONL traces with one `decision` record and one `call` record per call.

## The central risk: does a model change reach the next call?
Third-party material read while authoring (a pi-model-staging package page) says Pi fixes the model and reasoning once for an
agent run, so `pi.setModel()` inside a run may not change the in-flight loop, while rewriting `model` in
`before_provider_request` does, but only for the same provider because the endpoint and key stay bound to the original model.
I could not confirm this from the official docs or run it. The design therefore does this:
- same-provider changes: `setModel` (documented) plus payload rewrite in `before_provider_request`;
- cross-provider changes: only at sub-task boundaries, where a fresh child process picks its own provider;
- every `call` record logs requested versus provider-reported model, and a `switchDidNotTakeEffect` note is written when they differ.

**Test (to run by the author):** `scripts/probe_model_change.sh` runs two variants and writes `runs/probe/*.jsonl`. Record the
result here: `TODO: paste which variant changed the model at call N+1, with Pi version`.

## Unverified facts (stated plainly)
- Exact names of the usage fields Pi reports (`normaliseUsage` tries several spellings).
- How the built-in Harbor `pi` agent loads extensions (`HARBOR_EXT_ARGS` is left for the author to fill).
- The Pi and Harbor versions to pin: `TODO`.

## Rejected alternatives
- An LLM router as the only engine: costs tokens on every call and hides decisions. Kept optional, not built.
- Per-turn switching with no gate: cache loss on each switch makes frequent switching a net loss on long prefixes.
