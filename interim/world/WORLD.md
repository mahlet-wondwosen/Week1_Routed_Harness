# World: Copperline agent platform (software/copperline-routing)

A payments company with 220 engineers working through the Pi coding agent. A routing plugin picks a model tier for each task from a policy document. A usage meter tracks cost, and a rollout flag stages new plugin versions. This is the setting for "A World Where Routing Fails".

## Components (7)

| Id | Component | Role in the story |
|---|---|---|
| tasks | software/task-runner 1.0.0 | Engineer sessions sending tasks (review, plan, summarize paths) |
| router | software/model-router 1.0.0 | The routing plugin: floor tier per path, plan budget, one-tier fallback |
| provider | software/llm-provider 1.0.0 | The LLM provider API: usage fields, API version, rate limits |
| meter | software/usage-meter 1.0.0 | Spend and cached-share reporting |
| flags | software/feature-flag-service 1.0.0 | Rollout flag routing-v2: target 5000 bp, +500 bp every 30 min, client cache refresh every 5 min |
| request-log | builtin/message_log 1 | Routing decision log |
| policy-audit | builtin/audit_log 1 | Policy change audit log |

Connectors: tasks to router, router to provider, provider back to router, router back to tasks (query); provider usage stream to meter.

## Observability

Router dashboard, below-floor metric and router log; provider status; usage and cost dashboard; flag service served and configured rollout plus flag log; runner pool dashboard; policy change audit log.

## Timing

Clock starts 2026-12-09 09:00 UTC. A fault is injected at 11:00 virtual time, the solver is paged at 12:00, the run lasts 4 hours. The three scenarios share this world and differ only in the fault.
