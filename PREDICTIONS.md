# PREDICTIONS

Probability (0 to 1) that each scenario happens in my own runs of the routing plugin this week. No run of mine has produced evidence yet, so these follow from how the plugin is designed.

| Scenario | P | Reasons |
|---|---|---|
| review-floor-quiet (policy field renamed, floor silently 0) | 0.30 | The plugin reads its tier floors from one policy file by key name. If a key is misspelled or renamed, the floor reads as missing. I plan a load-time check that the floor keys exist, which lowers the odds, but I have not tested a renamed key yet. |
| cached-share-zero (provider usage fields renamed) | 0.20 | The switch-cost estimate and the receipt both depend on the cached and uncached token counts the provider reports. A field rename would zero the cached share. Providers rarely change these within one week, so this is lower. |
| rollout-not-landing (stale flag cache) | 0.10 | The first runs use no staged flag, so the plugin never reads one. This only happens if I add a rollout flag for the Best configuration, which I do not plan to. |

The spread reflects that the first scenario depends on code I write myself, the second on an outside provider, and the third on a feature I do not plan to use.
