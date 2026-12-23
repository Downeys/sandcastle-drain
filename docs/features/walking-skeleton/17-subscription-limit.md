---
title: Wait out the subscription limit and retry
status: drained
dependencies: [result-retries, ledger]
---

A long drain uses a lot of the subscription, and stage 4's drains of drain itself will reach its limit. When an agent call hits the limit, drain waits for the reset and retries the interrupted step, instead of giving up on the story ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md)).

## Acceptance criteria

- drain recognizes a limit hit: in place of a reply, an assistant event carries `"error": "rate_limit"`, and the agent call exits 1.
- drain takes the reset time from the latest `rate_limit_event`'s `resetsAt`, in Unix seconds, for the window that ran out: five-hour or seven-day. It never reads the time from the message text, which has no date.
- drain shows that it's waiting, and until when. It waits through the clock contract, then retries the interrupted agent call, resuming its session.
- A limit hit doesn't make the story need a human.
- The ledger records the interrupted agent call with the outcome `rate-limited` and the `terminalReason` Claude Code gave, and the retry as an agent call of its own.
- In the end-to-end test, the stub's implementer hits the limit with a reset a moment away. drain waits and retries, and the story drains.

## Seams under test

- **Domain: recognizing a limit hit and its reset time**, from recorded event shapes: catches the wrong window, and a time read from the text.
- **The use case**, with a fake clock: catches a wait that doesn't happen, or a retry of the wrong step.
- **The end-to-end test**: catches a limit hit that ends the story instead of waiting.

## Notes

- Commits made before the limit come back right after the failed call, through story 05's run that does nothing ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md)).
  - The retry's commit count must include them. Otherwise a retry that says `done` with no new commits would need a human.
- A ledger line's `outcome` is its agent call's outcome kind, so `rate-limited` is a new kind of `AgentCallOutcome` (story 09).
- The retry resumes the session with `--resume` in `claudeCode()`'s `extraArgs`, as story 06's retries do.
- Spike 4 took the limit's event shapes from a real limit hit in drain 0.5.0. Its `limit-replay.ts`, on the local `spike/agent-call-settings` branch, prints them.
