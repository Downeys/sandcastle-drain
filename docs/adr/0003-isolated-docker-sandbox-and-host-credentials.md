---
status: proposed
---

# Agents work in an isolated Docker sandbox; credentials stay on the host

Agents run arbitrary commands, so they must never hold the credentials that push code, merge pull requests or change a tracker. drain must also run natively on Windows, macOS and Linux:
- Requiring WSL2 on Windows was rejected as too painful to use.
- 0.5.0's bind-mounted sandbox broke on Windows: line endings, symlinked `node_modules`, and worktree teardown.

## Decision

- **Where things run.** drain runs natively on the host. Agents and checks run in a Docker container that drain manages through its own provider, built on sandcastle's `createIsolatedSandboxProvider`. The provider only calls the `docker` command, so Docker Desktop, Colima and Rancher Desktop all work.
- **No mounts.** Nothing from the host is mounted. sandcastle copies the repo in as a git bundle and brings commits back as patches, which the host applies with `git am --3way`.
- **One container per drain.** The container starts with the drain, serves every story and the feature review, and is removed when the drain ends. If a crash leaves one behind, the next `run` removes it.
- **One folder per story,** inside that container:
  - sandcastle clones the story branch into the folder once, and every step of the story works there. The folder is deleted when the story ends.
  - Each story also gets its own Claude configuration folder, so sessions never leak between stories.
  - When the story ends, anything it left running (a dev server, say) is stopped. The Gradle and Kotlin daemons stay up.
- **Caches in Docker volumes, one set per repo.**
  - The volumes hold package caches (Gradle, Maven, npm, pnpm) and Gradle's build cache, which drain turns on inside the container.
  - They stay warm across stories and drains.
  - Keeping one set per repo means one repo's agents can't tamper with another repo's builds.
  - `node_modules` and `build/` are rebuilt for each story by the repo's setup command.
- **Images.** drain's npm package ships Dockerfiles for a `node` and a `jvm` base image, built on the host (there's no image registry in v1). A repo extends one in `.sandcastle-drain/Dockerfile`, and drain rebuilds the image when that file's hash changes.
- **The Claude token is the only credential inside the sandbox.**
  - The token comes from `claude setup-token` and is read from the host environment as `CLAUDE_CODE_OAUTH_TOKEN`. It is passed to `docker` by name, so its value never appears in a command line.
  - Git pushes, signing, pull requests and tracker calls all happen on the host.
  - Inside the sandbox, git runs with `GIT_CONFIG_NOSYSTEM=1`, `GIT_TERMINAL_PROMPT=0` and an empty `credential.helper`.
  - The network stays open, so agents can reach package registries and documentation.
- **Self-test.** `doctor` runs it, and so does every `run` before its first story. Inside the sandbox it checks that:
  - a `git push --dry-run` to the repo's real remote fails for lack of credentials
  - `git credential fill` returns nothing for that remote's host
  - `gh auth status` and Docker access both fail
  - no token variable other than `CLAUDE_CODE_OAUTH_TOKEN` is set
  - nothing from the host's home folder is visible

  If any check finds access, `run` refuses to start. `git ls-remote origin` would prove nothing here, for two reasons: sandcastle points `origin` at a bundle it deletes after cloning, and a public repo answers `ls-remote` without credentials.

## Considered options

- **A container per story:** rejected. It isolates stories more simply, but every story would start with cold daemons and toolchains.
- **sandcastle's bind-mount Docker provider:** rejected for the Windows problems above, and because it exposes host files to agents.
- **The seatbelt and bubblewrap sandboxes:** deferred. They avoid Docker, but each would need its own cache and credential handling.
- **Running drain itself in a container:** rejected. drain holds the git and tracker credentials, and those must stay out of reach of the agents.

## Open until the spikes pass

From [the rewrite plan](../rewrite-plan.md):
- **Spike 2** checks:
  - the round trip on a Windows host, with commits coming back through `git am` with correct line endings
  - container reuse across two stories
  - a warm story reaching its implementer in under about 30 seconds
- **Spike 3** checks the self-test, and that the token stays off command lines.
- **Spike 6** runs the `jvm` image with Gradle on a Kotlin repo, cold and then warm.
