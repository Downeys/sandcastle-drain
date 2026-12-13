---
title: Keep every agent call's work in step with the host
status: ready
dependencies: [feature-branch]
---

sandcastle syncs a story's commits to the host after each agent call, and [ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md) records how that sync goes wrong without drain's help: work left uncommitted breaks the next sync, and a failed sync doesn't throw. This story adds drain's safeguards. From here on a story makes several agent calls, first its retries and then its fix loop, so each must find on the host exactly what the sandbox holds.

## Acceptance criteria

- Every agent call runs through drain's wrapper around sandcastle's `claudeCode()` provider. The wrapper puts drain's agent-call marker line first, and sets the agent call's variables after it. Nothing goes through the provider's `env`.
- Once the agent exits, the wrapper saves anything left uncommitted, tracked or untracked, as a patch in the story run's logs, then discards it. Ignored files, such as `node_modules`, stay.
- After every agent call that succeeds, drain compares the tree of the story branch on the host with the tree at `HEAD` in the sandbox. If they differ, the story needs a human, and the reason says so.
- After an agent call that fails, drain skips that comparison, because the call's commits wait in the sandbox. If no step follows, drain brings them back with one more run, of a command that does nothing, before the story's folder is deleted.
- An agent's edit to a file stored with CRLF reaches the host with its CRLF intact.
- In the end-to-end test, the stub's implementer leaves a file uncommitted. The story run's logs hold a patch with that file, the story still drains, and the feature branch doesn't have the file.

## Seams under test

- **The `AgentRunner` port's contract suite**, against `SandcastleAgentRunner` with the stub and the test provider: catches the wrapper's quoting, the patch's contents, and a host that doesn't match the sandbox, forced by a conflicting change in the host's story worktree; misses Docker specifics, which stage 3 covers.
- **The end-to-end test**: catches leftovers that reach the feature branch.

## Notes

- Stage 3's Docker provider recognizes an agent call by the marker, to pass it the Claude token. The test provider ignores the marker.
- sandcastle has no hook between the agent's exit and its sync, which is why the wrapper does this inside the agent's command.
- Starting points on the local spike branches: spike 2's `withCleanTree`, spike 3's `asAgentCall`, and spike 5's tree comparison in `story-state.ts`.
