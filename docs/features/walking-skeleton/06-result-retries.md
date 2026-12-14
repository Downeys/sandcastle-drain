---
title: Retry a structured result that fails its schema
status: drained
dependencies: [sandbox-sync]
---

An agent sometimes ends without its result block, or with JSON that's invalid or fails its step's schema. drain retries it in the same session, as sandcastle's `Output.object` would have, before deciding that the story needs a human ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md)).

## Acceptance criteria

- A result that is missing, isn't valid JSON, or fails its step's zod schema is retried up to twice. Each retry resumes the agent call's session with `--resume`, and sends back what was wrong in the wording of sandcastle's `Output.object`.
- Each retry is an agent call of its own.
- A result that's still invalid after the second retry makes the story need a human, with the last error as the reason.
- The same parser reads every step's structured result, and retries it the same way.
- In the end-to-end test, the stub's implementer first replies without a result block, then replies with a valid one when resumed. The story drains, and the stub's invocation log shows that the retry resumed the first call's session.

## Seams under test

- **The use case**, with a fake `AgentRunner`: catches how retries are counted and which reason the story ends with; misses the retry prompt's wording.
- **The `AgentRunner` contract's suite**, with the stub: catches the wording sent back and the session the retry resumes.

## Notes

- Each retry runs through the sandcastle agent runner's `agentCall()`, as every agent call does since story 05. So it gets its own number in the story run's logs, its own patch of what it left uncommitted, and its own tree check.
- Pass `--resume` through `claudeCode()`'s `extraArgs`, not through sandcastle's `resumeSession`. Before it resumes a session, sandcastle looks for the session's file on the host, and an isolated provider never puts it there. Spike 4 found that the flag alone works, because Claude finds the session in the story's Claude folder.
- Spike 4's `feedback`, in `structured-output.ts` on the local `spike/agent-call-settings` branch, holds sandcastle's retry wording word for word.
