# SOURCES: mechanism to source

| Mechanism | Used by | Source | Status |
|---|---|---|---|
| A routing plugin reads the tier floor from one named field of a policy document; a renamed field leaves the floor at 0 | review-floor-quiet | Platform component software/model-router 1.0.0 (docs and tests), opened 10 Dec 2026 | Read in the component; behaviour is the simulator's, not measured on a real Pi plugin |
| Provider usage fields input_tokens, cache_creation_input_tokens, cache_read_input_tokens | cached-share-zero | Anthropic prompt caching docs, fetched 7 Dec 2026 | Verified in docs. A renamed-field variant is simulated by the platform component |
| Cached reads priced far below normal input, so zero cached share raises spend | cached-share-zero | Anthropic prompt caching docs, fetched 7 Dec 2026 | Verified in docs |
| A rollout flag read through a client cache can stay at an old value when the cache stops refreshing | rollout-not-landing | Platform component software/feature-flag-service 1.0.0, opened 10 Dec 2026 | Simulated behaviour; general engineering pattern, no external source cited |
| Hooks before_provider_request, model_select | context for the Saturday plugin | Pi extensions docs | Verified in docs |
| Open Pi routers with cache-aware or explainable switching already exist | README, credit | pi-shift-router, pi-smart-router, auto-model-router, @kdejaeger/pi-model-router (pi.dev package pages, 7 Dec 2026) | Credit in README; code not reviewed for reuse |

Honest limit: the three fault mechanisms are the platform's simulated component faults. They model the failure shape, not measured Pi or provider behaviour.
