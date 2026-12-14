---
title: Keep every agent call's work in step with the host
status: drained
dependencies: [feature-branch]
---

sandcastle syncs a story's commits to the host after each agent call, and [ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md) records how that sync goes wrong without drain's help: work left uncommitted breaks the next sync, and a failed sync doesn't throw. This story adds drain's safeguards. From here on a story makes several agent calls, first its retries and then its fix loop, so each must find on the host exactly what the sandbox holds.

## Acceptance criteria

- Every agent call runs through drain's wrapper around sandcastle's `claudeCode()` provider. The wrapper puts drain's agent-call marker line first, and sets the agent call's variables after it. Nothing goes through the provider's `env`.
- Once the agent exits, the wrapper saves anything left uncommitted, tracked or untracked, as a patch in the story run's logs, then discards it. Ignored files, such as `node_modules`, stay.
- A story run's logs go in `.sandcastle-drain/runs/<drain>/<story>/`. A drain's id is the UTC time it started, such as `2026-12-14T103205Z`. drain adds `.sandcastle-drain/runs/` to the target repo's info/exclude.
- After every agent call that succeeds, drain compares the tree of the story branch on the host with the tree at `HEAD` in the sandbox. If they differ, the story needs a human, and the reason says so.
- After a failed call, drain first brings its commits back with one more run, of a command that does nothing, then compares.
- When the trees differ, drain saves the sandbox's commits as a patch series in the story run's logs, and the reason names that file. A sync that sandcastle reports as failed counts as a difference too.
- An agent's edit to a file stored with CRLF reaches the host with its CRLF intact.
- In the end-to-end test, the stub's implementer leaves a file uncommitted. The story run's logs hold a patch with that file, the story still drains, and the feature branch doesn't have the file.

## Seams under test

- **The `AgentRunner` contract's suite**, against `SandcastleAgentRunner` with the stub and the test provider: catches the patch's contents, a failed call's commits that don't come back, and a host that doesn't match the sandbox, forced by a conflicting change in the host's story worktree; misses Docker specifics, which stage 3 covers.
- **The wrapper's quoting**, through sandcastle with the stub and the test provider: catches a variable that doesn't reach the agent as it was given.
- **The end-to-end test**: catches leftovers that reach the feature branch.

## Notes

- Stage 3's Docker provider recognizes an agent call by the marker, to pass it the Claude token. The test provider ignores the marker.
- sandcastle has no hook between the agent's exit and its sync, which is why the wrapper does this inside the agent's command.
- Starting points on the local spike branches: spike 2's `withCleanTree`, spike 3's `asAgentCall`, and spike 5's tree comparison in `story-state.ts`.
