---
title: Run each story's sandbox in the drain container
status: ready
dependencies: [drain-container]
---

drain's Docker provider takes the test sandbox provider's place in real drains. Each story gets a folder in the drain container, and sandcastle's commands run there through `docker exec` ([ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md)). Only agent calls get the Claude token. This story also puts the stub `claude` in a test image, so a Docker test can run a whole drain as the end-to-end test does.

## Acceptance criteria

- drain's Docker provider is built on sandcastle's `createIsolatedSandboxProvider`. Its `create()` makes the story's folder, `/stories/<story>`, with the story's Claude configuration folder, `claude/`, inside it. sandcastle clones the story branch into `repo/`.
- Every command runs as `agent` through `docker exec`, in the story's folder unless sandcastle names another, with `CLAUDE_CONFIG_DIR` set to the story's Claude folder. Its stdout streams back line by line. A command that sandcastle runs with `sudo` runs as root.
- The provider ignores the variables that sandcastle hands to `create()` ([ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md)).
- `copyIn` and `copyFileOut` copy byte for byte. A folder goes in with `docker cp` and is then owned by `agent`. A file goes through `docker exec`'s stdin or stdout.
- sandcastle's `git config --global` commands run under `flock` on a lock file in the container, so runs that start together don't collide. The provider recognizes them by that prefix.
- The provider passes `CLAUDE_CODE_OAUTH_TOKEN` by name (`-e CLAUDE_CODE_OAUTH_TOKEN`), and only to the `docker exec` whose command starts with drain's agent-call marker line. The token's value never appears in a command line. Setup, checks, sandcastle's git work and the run that brings a failed call's commits back never get it.
- When a story ends, the provider stops every process in the container except the keep-alive process and the Gradle and Kotlin daemons. Then it deletes the story's folder.
- A sandbox whose id starts with `_`, such as the feature review's `_feature-review`, works like any story's.
- drain's lens copies, in `lenses/<lens>` beside the story's clone, can be added, written by their lenses and removed.
- In Docker tests, a test image extends drain's `node` image with the stub `claude` first on `PATH`, and the test reads the stub's invocation log back from the container.
- A Docker end-to-end test drains a small feature through `drain-cli.ts` with the Docker provider and that test image. One story drains after a result retry, a fix loop, a review round with parallel lenses and a polish. Another needs a human. The feature review runs. The feature branch, the stories' statuses and the drain summary are as the stub's script says.

## Seams under test

- **The Docker provider's suite**, a Docker test of the provider through sandcastle's `createSandbox`, with the stub in the container: catches sync and CRLF mistakes, copies that change bytes, `flock` collisions in parallel runs, a token that reaches an exec it shouldn't or a command line, a story's processes that outlive it, daemons that get stopped, and an id with `_` or a lens copy that fails; misses drain's wrappers around sandcastle, which the `AgentRunner` contract's suite covers on the test provider.
- **The Docker end-to-end test**: catches a drain that works on the test provider and not in the drain container, on Linux in CI.

## Notes

- Starting points: `DrainContainer.storyProvider`, `CLOSE_STORY`, `copyIn` and `copyFileOut` in `drain-container.ts` on the local `spike/kotlin-gradle` branch. `asAgentCall` and its marker are already on main.
- The `AgentRunner` contract's suite stays on the test provider. It looks into that provider's folders on the host, and the wrappers it tests are the same on every provider.
- The token test sets a fake `CLAUDE_CODE_OAUTH_TOKEN` (story 01). It checks the environment of a marked exec and of each unmarked one, the command lines in the container, and `docker inspect`.
- A sandcastle upgrade must be checked against the `git config --global ` prefix. sandcastle 0.20 words those commands as 0.19 did ([ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md)).
- Start `docker` without a shell, so nothing is quoted twice on the host ([TypeScript rules](../../../.claude/rules/typescript.md)).
- The stub is TypeScript that Node runs as it is, so the test image copies it, and what it imports, into the container.
- Docker's container and volume names can't start with `_`, but drain's names hold no sandbox id. Only the story's folder does.
- Walking skeleton stories 12 and 15 left the lens-copy folder and the `_feature-review` id to this story.
