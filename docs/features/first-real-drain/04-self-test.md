---
title: Refuse to start a drain unless the self-test passes
status: ready
dependencies: [docker-provider]
---

Agents run arbitrary commands, so before its first story `run` proves that an agent call can reach no credential but the Claude token ([ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md)). The self-test runs in the drain container as an agent call would, and takes about a second. In stage 4, `doctor` runs it too.

## Acceptance criteria

- `run` refuses to start, before it builds any image, when `CLAUDE_CODE_OAUTH_TOKEN` is missing or empty. It says to get a token with `claude setup-token`.
- Once the drain container has started, and before the first story, drain runs the self-test in it as `agent`, with the token passed by name as an agent call gets it.
- The self-test checks that:
  - a `git push --dry-run` to the repo's `origin` fails for lack of credentials
  - `git credential fill` returns nothing for `origin`'s host
  - gh isn't installed, or `gh auth status` fails
  - Docker is out of reach: no Docker socket that answers, no `DOCKER_HOST`, no `docker` command, and no daemon on `host.docker.internal` ports 2375 and 2376
  - no token variable is set but `CLAUDE_CODE_OAUTH_TOKEN`, and no `SSH_AUTH_SOCK`
  - nothing from the host is visible: no mount but Docker's own and the cache volume, none of Docker Desktop's host paths, and no credential file in the agent's home, Maven's and Gradle's included ([ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md) lists them)
- If any check finds access, or can't tell, `run` refuses to start. It names each check that didn't pass and what it found, removes the drain container, and touches no story. A push that fails for another reason, such as no network, can't tell.
- A repo with no `origin` remote makes `run` refuse, and say that the self-test needs one.
- What the self-test reports never holds a secret's value. A credential key in a `gradle.properties` is reported by its name, and drain redacts anything that looks like a token before it shows or saves the report.
- The terminal shows that the self-test passed and how long it took. Its report goes in the drain's folder.
- The test sandbox provider has no self-test.
- In Docker tests, the self-test passes in drain's container against a `github.com` remote. It fails, naming the check, in a container given each kind of access in turn: a credential helper that answers, a token variable, a credential file in the agent's home, a Gradle credential key, a host folder mounted in, and the Docker socket.
- A credential helper that an agent writes in its global git config doesn't make the self-test fail, because the container's empty `credential.helper` clears it.
- The README documents what a drain needs for the self-test to pass: the token from `claude setup-token` in `CLAUDE_CODE_OAUTH_TOKEN`, an `origin` remote, and a repo Dockerfile that adds no credential files.

## Seams under test

- **Reading the self-test's report**, as unit tests from sample output: catches a check missing from the output, an unknown verdict, and a detail that keeps a secret; misses the checks themselves.
- **The self-test in Docker**: catches a check that misses its kind of access, or finds access where there's none.
- **The use case that drains a feature**, with a fake `AgentRunner` whose per-drain start refuses: catches a story that starts, or a status that's written, after a refusal.

## Notes

- Starting points: `self-test.ts`, and `probes.ts`'s `redact`, on the local `spike/kotlin-gradle` branch. Its `self-test-run.ts` plants the Maven and Gradle files, and spike 3's leaky control, on `spike/credential-self-test`, gives the other kinds of access.
- The self-test is drain's own exec, not a `Sandbox.run()`. It goes to the drain container directly, with the token passed by name as the provider passes it to an agent call.
- GitHub asks for credentials before any push, so the push check works for a public repo too. `git ls-remote origin` proves nothing ([ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md)).
- The push check needs the network. A Docker test that pushes to `github.com` runs only in CI's Docker job and in `npm run test:docker`.
- Stage 4 decides how drain runs on a repo with no remote, or with a remote it doesn't support, such as the Kotlin/Gradle repo for 0.6.0.
