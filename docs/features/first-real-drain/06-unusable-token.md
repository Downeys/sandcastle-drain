---
title: Stop the drain when the Claude token stops working
status: ready
dependencies: [docker-provider]
---

A Claude token from `claude setup-token` lasts a year, and a person can revoke it sooner. After that, every agent call fails the same way. Carrying on would mark each remaining story as needing a human, for a reason that isn't the story's. So drain recognizes Claude Code's authentication error in the agent call's stream, as it recognizes a limit hit (walking skeleton story 17). Then it stops the drain and says how to renew the token ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md)).

## Acceptance criteria

- The story's first commit records an agent call with an invalid token, made by Claude Code in drain's `node` image through drain's Docker provider: its stream events and exit code. They join the stub's recorded events, and the stub can print them. A call with an invalid token costs nothing.
- drain recognizes an unusable token by the authentication error that the recording shows, in place of a reply, on the agent's own assistant event, whose `parent_tool_use_id` is `null`. A subagent's error, or a reply that quotes one, isn't an unusable token. drain checks for it before an early end, as it does for a limit hit.
- An unusable token stops the drain:
  - The story stays `in-progress`, with no drain note, and its story run's state stays at its last completed step, so stage 4's resume can pick it up.
  - In a review round, drain first waits for every lens to settle, as it does when a lens's call throws.
  - In the feature review, nothing lands.
  - No later story starts, and the feature review doesn't run.
  - drain writes no drain summary, since the drain stopped before its end, and exits non-zero.
- A limit retry that finds the token unusable, such as after a wait of days, stops the drain the same way.
- The ledger records the call with an outcome of its own, named for Claude Code's error, as `rate-limited` is named for `rate_limit`.
- drain's last lines say that Claude refused the token and how to renew it: run `claude setup-token`, and set `CLAUDE_CODE_OAUTH_TOKEN` to the new token. They name the story that stays in progress, to set back to `ready` until resume arrives in stage 4. They never show the token.
- In the end-to-end test, the stub's implementer reports an unusable token in the second story. The first story drains, the second stays in progress, the third doesn't start, and drain exits non-zero with the steps to renew the token.

## Seams under test

- **Domain: recognizing an unusable token**, from the recorded events: catches a subagent's error, a quoted one, and a limit hit taken for one.
- **The use case that drains a feature**, with a fake `AgentRunner`: catches a drain that carries on, a story that needs a human, a status or drain note that's written, and a review round that stops before its lenses settle.
- **The end-to-end test**: catches the wiring, the exit code and the message.

## Notes

- drain 0.5.0 met an expired token as `401 OAuth access token has expired` on its first agent call. No recording of the stream holds one yet.
- drain doesn't check the token before the first story. That would spend a model call on every drain, and the first agent call finds a bad token within seconds.
- `AgentCallOutcome` gains a kind, so the ledger line and the drain summary handle it too (walking skeleton stories 09 and 16).
- Today a drain stops before its end only by throwing, such as when a state save fails. An unusable token is an expected outcome, so it's a value ([TypeScript rules](../../../.claude/rules/typescript.md)): `DrainFeatureResult` gets a kind for it.
