---
title: Stop a silent agent call before bringing its commits back
status: ready
dependencies: [docker-provider]
---

When an agent call prints nothing for the length of sandcastle's idle timeout, sandcastle fails the call. But it never stops the agent's process: in sandcastle 0.20, too, the agent's `exec` gets no abort signal. The agent can then go on committing while drain brings the call's commits back and runs the tree check (walking skeleton story 05). This story stops the agent first. It also gives every agent call an idle timeout longer than the agent's longest Bash command ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md)).

## Acceptance criteria

- After an agent call fails at the idle timeout, drain stops the call's agent, and the processes it started, before the run that brings the call's commits back. The tree check then compares a tree that nothing is changing.
- The Gradle and Kotlin daemons, which serve every story, keep running.
- Every agent call runs with an idle timeout of 900 seconds. sandcastle's default of 600 seconds equals the longest that Claude Code's Bash tool lets a command run, and a Bash command prints nothing to the stream while it runs.
- The story still needs a human, with a reason that names the idle timeout, and the ledger records the call as `failed`.
- In the `AgentRunner` contract's suite, on the test provider, drain stops a silent call before its bring-back run, and stops no call that didn't go silent.
- In the Docker provider's suite, a stub call goes silent past a short idle timeout, then commits. drain stops it before the bring-back run, its late commit never reaches the story branch, and the tree check passes.

## Seams under test

- **The `AgentRunner` contract's suite**, on the test provider, with a short idle timeout: catches a stop that comes after the bring-back run, or after a call that didn't go silent; misses whether the processes really stop.
- **The Docker provider's suite**: catches a stopped call whose processes keep running, and a stop that takes a daemon with it.

## Notes

- drain's runner knows that a call went silent from sandcastle's `AgentIdleTimeoutError` ([run-agent.ts](../../../src/infrastructure/sandcastle-agent-runner/utils/run-agent.ts)). The test needs the idle timeout to be short, so the runner takes it as an option, which defaults to 900 seconds.
- The provider knows an agent call by its marker line. It can start each agent call in a process group of its own (`setsid`), note the group in the story's folder, and stop that group. A daemon has left the group, so it keeps running.
- sandcastle 0.20's `exec` takes an abort `signal`, but sandcastle passes none when the idle timeout fires. If a later sandcastle does, the provider can stop the call on the signal instead, and drain's own stop stays as a safeguard.
- Claude Code's `BASH_MAX_TIMEOUT_MS` raises the Bash tool's limit. drain doesn't set it, and an idle timeout below it would come back.
- Walking skeleton story 05 left the stop to this story.
