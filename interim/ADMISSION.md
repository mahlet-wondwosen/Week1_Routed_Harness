# ADMISSION: results as of 10 Dec 2026 (EAT)

Project: Week 1 Interim, handle mahlet-wondwosen01. World: software/mahlet-wondwosen01-copperline-routing, version 1.0.3 (7 components, in the software domain, observability through policy-audit and request-log). The world compiles.

| Scenario | Stored version | Admission | Check job id | Finished (UTC) |
|---|---|---|---|---|
| cached-share-zero | 1.0.4 | Admitted, all checks passed | a933a5c8-3776-4278-bad5-fa14359b400a | 2026-12-10 11:20 |
| review-floor-quiet | 1.0.4 | Admitted, all checks passed | c1759e20-d489-41f0-a410-42f8613b9592 | 2026-12-10 11:20 |
| rollout-not-landing | 1.0.4 | Admitted, all checks passed | c4df85b8-05e6-4f63-97ef-8f7694a03243 | 2026-12-10 11:22 |

Checklist: 3 of 3 scenarios admitted, 3 sealed halves complete.

## What went wrong first, and the fix
Earlier versions failed the first check (schema_lints) with `source_does_not_compile`, code `integrity`. The files were written as one-line JSON. Rewriting every file as normal block-style YAML, quoting all HH:MM times, and raising the versions (world 1.0.3, scenarios 1.0.4) fixed it. The files in interim/world/ are the ones that were admitted.
