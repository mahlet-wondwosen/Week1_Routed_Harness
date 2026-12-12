# MEMO (one page)

To: programme reviewers. From: Mahlet Wondwosen.

**What I built.** A Pi extension that routes each model call by session signals, prices every switch against staying
(prefix size, cache warmth, cache write premium), applies floors after the engine's answer, and can hand sub-tasks to a
fresh context. Two engines, neither calls an LLM. `/route` explains each decision; `/route off` stops routing.

**What the evidence says.** TODO after runs: resolved counts and costs for A, B and Best on the shared held-out set, taken
from RESULTS.md, plus how the predictions in PREDICTIONS.md held up.

**What I did not verify.** See KNOWN_GAPS.md. The main items: whether a model change takes effect at the next call (probe
result in DESIGN.md), the logistic weights are hand-set, and the second provider's prices.

**Where it fails.** TODO from FAILURES.md; compare with the five failures predicted before running.

**Would I ship it?** TODO: answer from the results. If Best does not beat B on resolved tasks, say so.
