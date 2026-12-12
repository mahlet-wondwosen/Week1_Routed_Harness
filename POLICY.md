# POLICY

The policy lives in `policy/routing-policy.jsonc`. It is plain data. Engines never read it to decide; the router applies it
after the engine answers.

## Order of evaluation, each model call
1. Signals are computed from the last tool results (`core/signals.ts`).
2. The configured engine advises a tier and effort (`engines/rules.ts` or `engines/logistic.ts`). Neither calls an LLM.
3. Step-down rule: a downward move is held while inside the dwell window, held while tests are red, and limited to one tier.
4. Floors: sensitive paths (auth, payment, migrations, .env, CI files) never run below tier 2; failing tests never below tier 2;
   twice the failure threshold forces tier 3. Floors are applied after the engine, so a bad engine cannot route under them.
5. Switch pricing: the stay-versus-switch cost over a horizon of calls is computed and logged (`core/switchcost.ts`).
6. Gate: a downward switch that does not save at least the configured amount and fraction over the horizon is blocked.
   Upward moves and floor moves are priced and logged but not blocked.

## Limits (policy version 1)
- Allowed models: only the three models in `allowedModels`. A model outside the list stops the policy from loading.
- Cost ceiling per task: $3.00. Once the task has cost that much (provider-reported), the router will not step up, except for floors.
- Latency target: 60 seconds median per call. Above it, and while nothing is failing, the router may step down one tier.
- A policy file with a missing or renamed floor key does not load, so a floor can never silently read as zero.

## Step-up signals (any one triggers)
- failed commands in the recent window at or above the threshold
- edits to the same file at or above the threshold
- turns without progress at or above the threshold

## Step-down rule
Five clean turns in a row, tests green, at least four turns since the last switch, one tier at a time.

## Cache and switch economics
A switch never reuses the old model's cache. The new model starts cold, so the prefix is priced at the cache write price.
A cache older than the provider lifetime (5 minutes for Anthropic) is already cold when staying, so staying has no
warmth advantage. Compaction is treated as a cache reset for the next call.

## Switching it off
`/route off` or `ROUTED_HARNESS_OFF=1`. The session then keeps whatever model it is on. `/route on` re-enables it.