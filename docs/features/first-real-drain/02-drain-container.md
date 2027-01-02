---
title: Start one drain container per drain, and remove it when the drain ends
status: ready
dependencies: [sandbox-images]
---

One drain container serves every story of a drain and its feature review, so caches and daemons stay warm from story to story ([ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md)). Today `SandboxProviderFactory` gives each story a provider, and nothing starts or ends anything for the whole drain. This story adds that per-drain start and end, and the drain container behind them. Story 03 opens each story's sandbox in it.

## Acceptance criteria

- drain starts its sandboxes once per drain. It starts them after it has checked the config and the feature and merged `main` into the feature branch, and before the first story's status is written. A drain with no ready stories starts nothing.
- drain shows that it's starting its sandboxes, then what it built and how long that took.
- drain ends its sandboxes when the drain ends, however it ends: after the feature review, after a problem that stops the drain, or on an error. A drain that's killed before it can end them leaves its drain container for the next `run` to remove.
- The test sandbox provider's start and end do nothing, and the end-to-end test still passes.
- When the `docker` command is missing or Docker isn't running, the drain stops before any story, says so, and exits non-zero.
- Starting the drain container:
  - builds or finds the sandbox image (story 01)
  - creates the repo's cache volume, `sandcastle-drain-cache-<key>`, if it's missing
  - runs the container `sandcastle-drain-<key>-<drain id>`, detached, with `--init`, a keep-alive process as its main process, and the cache volume at `/home/agent/.cache/drain`
  - runs it with `--restart unless-stopped`, so a Docker restart during a wait for the subscription limit brings it back with its story's folder and Claude sessions
  - labels it with the repo's key, the drain's id, and the host and process id of the drain that started it
  - sets `GIT_CONFIG_NOSYSTEM=1` and `GIT_TERMINAL_PROMPT=0` in its environment, and through `GIT_CONFIG_*`, `safe.directory=*` and an empty `credential.helper`. None of them is a secret, since `docker inspect` shows them all.
  - writes drain's `gradle.properties` in Gradle's user home on the volume, which outranks the repo's own. It holds `org.gradle.caching=true`, and `org.gradle.java.installations.paths` listing every JDK in `/opt/java` when there is one.
- Before it starts its own, drain removes each drain container that a crash left behind. That's a container labelled with the repo's key, on this host, whose drain process has ended. While one whose process is still running exists, `run` refuses to start and names that drain, so a repo has one drain at a time. A container labelled with another host is left alone.
- When the drain ends, drain removes its drain container. The cache volume stays for the next drain.
- A drain container that stops for good or disappears during a drain stops the drain, with its story in progress, and drain says that the container is gone. No story needs a human because of it.
- A Docker test starts a drain container and checks its labels, environment, volume, restart policy and `gradle.properties`. A file in `/stories` survives `docker restart`. The container is removed when the drain ends, and a leftover whose process has ended is removed by the next start. A start while a live drain's container exists is refused.

## Seams under test

- **The use case that drains a feature**, with a fake `AgentRunner` that records its per-drain start and end: catches a start before the merge or after a status is written, a start when no story is ready, and an end that's skipped when the drain stops or throws; misses Docker.
- **The drain container**, in a Docker test: catches its labels, environment, volume, `gradle.properties`, restart policy and the removal of leftovers.

## Notes

- `SandboxProviderFactory` only has `forStory` ([sandbox-provider-factory.ts](../../../src/infrastructure/sandcastle-agent-runner/types/sandbox-provider-factory.ts)). The per-drain start and end go behind the `AgentRunner` contract, so `drainFeature` never sees Docker. The start can refuse, as story 04's self-test will.
- `createSandbox` can still fail for other reasons. Today, any failure but a `WorktreeError` stops the drain with its story in progress, and that stays.
- Check how sandcastle surfaces a provider's `exec` that rejects, such as after the container is gone. A call that fails on that would otherwise need a human, and its bring-back run would count the host out of step.
- `process.kill(pid, 0)` tells whether a process is running, on Windows, macOS and Linux.
- Starting points: `DrainContainer.start` and `WRITE_GRADLE_PROPERTIES` in `drain-container.ts` on the local `spike/kotlin-gradle` branch.
- Docker's names must start with a letter or digit, and allow letters, digits, `_`, `.` and `-`. A drain's id, such as `2026-12-14T103205Z`, fits.
- In spike 6, the first story on a new cache volume took 89 s to reach its implementer, and the first story of a later drain 14 s ([ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md)).
