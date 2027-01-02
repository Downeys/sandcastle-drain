---
title: Drain with Claude Code in drain's Docker sandbox
status: ready
dependencies: [self-test, silent-agent-call, unusable-token, unsigned-sync]
---

The swap. `main.ts` builds drain's Docker provider and hands it to the sandcastle agent runner, so `drain run` drains for real. Until now only tests handed in a provider, and without one `drain run` said that drain's sandbox arrives in stage 3. This story also keeps sandcastle's own output off the terminal, so a real drain shows drain's lines only.

## Acceptance criteria

- `main.ts` builds drain's Docker provider, and `drain run <feature>` drains with it and Claude Code. The provider only calls the `docker` command, so Docker Desktop, Colima and Rancher Desktop all work, on Windows, macOS and Linux.
- The path without a sandbox goes: drain no longer says that its sandbox arrives in stage 3, and `DrainFeatureResult` loses `no-sandbox`. Tests that drain a valid feature hand in the test provider, as the end-to-end test does.
- sandcastle's log files go in the drain's folder, beside each story run's logs, rather than in the target repo's `.sandcastle/logs/`.
- What sandcastle prints to the console during a drain goes to `sandcastle.log` in the drain's folder, not to the terminal. That includes its two lines for every run and its `git am` recovery text. drain's own reason for a story whose host is out of step already names the patch series that drain saved.
- The README's status note says what drain does now. Its "In your repo" section says what a real drain needs: Docker, the Claude token, an `origin` remote, and a `.sandcastle-drain/Dockerfile` for a repo that needs more than the `node` image.
- A `drain run` test with no `docker` command on its `PATH` shows that `main.ts` uses drain's Docker provider: the drain stops before any story, and says that it found no `docker` command.

## Seams under test

- **`drain run` as a process**, with no Docker: catches a `main.ts` that still runs without drain's provider; misses everything a model does, which the first real drains cover.
- **The Docker end-to-end test**: catches sandcastle's lines on the terminal, and log files left in the target repo.

## Notes

- `main.ts` takes a sandbox provider only from tests today ([main.ts](../../../src/main.ts)). The end-to-end harness, `drain-cli.ts`, keeps handing one in.
- sandcastle writes to the console with `console.log` and `console.error`. drain itself writes only to the streams that `runCli` is given, so `main.ts` can route the console for the drain's length.
- In its default file-logging mode, sandcastle prints `[<name>] Started on branch …` and `tail -f <log>` for every run. Its recovery text, which tells a person to run `git am --continue` in sandcastle's own worktree, doesn't fit drain, which saves the sandbox's commits and makes the story need a human ([ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md)).
- Each `Sandbox.run()` takes a `logging` option, which sets where its log file goes.
- After this story come the first real drains, a checklist in the [rewrite plan](../../rewrite-plan.md).
- Walking skeleton story 05 left drain's answer to sandcastle's recovery text to this story.
