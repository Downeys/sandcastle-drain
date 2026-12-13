---
title: Pass each step's model, effort and limits on every agent call
status: ready
dependencies: [implementer]
---

Every step has its own model, effort and limits ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md)), and its own compaction window, with a `PreCompact` hook that steers the summary ([ADR 0007](../../adr/0007-compact-early-instead-of-splitting.md)). Without them, Claude Code runs at `medium` effort and picks a window of its own. This story adds `.sandcastle-drain/config.yaml` with each step's settings, passes them on every agent call, and stops a story whose agent call ends early.

## Acceptance criteria

- drain reads `.sandcastle-drain/config.yaml` and checks it with zod. An invalid file stops the drain before any story, naming the key and the problem. Without the file, the defaults apply.
- Each step has a `model`, `effort`, `maxTurns`, `maxBudgetUsd` and `compactAt`. The steps are the implementer, the fixer, the polisher, and each lens by name.
- The defaults are:
  - Claude Opus 5.5 for every step
  - effort `xhigh` for the implementer, `max` for the security lens, and `high` for every other step
  - a `compactAt` of 200,000 tokens
  - no limit on turns or budget
- A `compactAt` under 100,000 tokens is refused, because Claude Code ignores it.
- Every agent call passes its step's `--model` and `--effort`, and its `--max-turns` and `--max-budget-usd` when they're set. Its `--settings` hold `autoCompactWindow` and a `PreCompact` hook. The hook tells the summary to keep the acceptance-criteria checklist with each criterion's status, the slices still to do, and the decisions made so far.
- An agent call that ends early makes the story need a human. The reason comes from the `result` event's `terminal_reason`, such as `max_turns`, `budget_exhausted` or `rapid_refill_breaker`, or else from sandcastle's error. Until story 17, reaching the subscription limit counts as ending early.
- The stub's invocation log shows each step's settings on its agent calls.

## Seams under test

- **The config adapter**, on files in a temp folder: catches defaults, refusals and error messages.
- **The `AgentRunner` port's contract suite**, reading the stub's invocation log: catches a flag or setting that isn't passed, or is passed wrong.
- **Domain: from an early end to a story that needs a human**, as unit tests: catches each `terminal_reason`.

## Notes

- sandcastle's `claudeCode()` turns its `config` into `--settings`, and refuses `model`, `effortLevel`, `env` and `permissions.defaultMode` in it.
- `rapid_refill_breaker` ends a call whose `subtype` is still `success`, so `subtype` alone isn't enough ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md)).
- Overriding settings with `config.local.yaml` or `--set` comes in stage 4.
