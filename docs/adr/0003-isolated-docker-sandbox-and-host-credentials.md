---
status: proposed
---

# Agents work in an isolated Docker sandbox; credentials stay on the host

Agents run arbitrary commands, so they must never hold the credentials that push code, merge pull requests or change a tracker. drain must also run natively on Windows, macOS and Linux:
- Requiring WSL2 on Windows was rejected as too painful to use.
- 0.5.0's bind-mounted sandbox broke on Windows: line endings, symlinked `node_modules`, and worktree teardown.

## Decision

- **Where things run.** drain runs natively on the host. Agents and checks run in a Docker container that drain manages through its own provider, built on sandcastle's `createIsolatedSandboxProvider`. The provider only calls the `docker` command, so Docker Desktop, Colima and Rancher Desktop all work.
- **No mounts.** Nothing from the host is mounted. sandcastle copies the repo in as a git bundle and brings commits back as patches, which the host applies with `git am --3way`. Spike 2 found what that round trip needs:
  - **`am.keepcr=true` for host git.** Without it, `git am` strips the CR from every patch line. An edit to a file stored with CRLF then fails to apply, and a new file written with CRLF lands with LF.
    - drain adds the setting to its own environment through `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_<n>` and `GIT_CONFIG_VALUE_<n>`, after any entries already there.
    - Every git command sandcastle starts on the host inherits it, and no config file changes.
  - **A check after every agent call.** A failed sync doesn't throw.
    - `run()` resolves with fewer commits, and the patches stay in the host worktree. `git am` stops at the first patch that fails, and sandcastle's next sync retries the same patches.
    - So after each agent call, drain compares the tree of the story branch on the host with the tree at HEAD in the sandbox.
    - If they differ, the story needs a human.
  - **A clean working tree after every agent call.** sandcastle also carries uncommitted and untracked files back, and applies them again after every later call, which breaks the story's next sync.
    - sandcastle has no hook between the agent's exit and the sync, so drain wraps each agent's command.
    - Once the agent exits, the wrapper saves anything left uncommitted as a patch for the story run's logs, then discards it.
    - Ignored files, such as `node_modules`, stay.
  - **What patches lose.** An empty commit is dropped. `git am` strips a leading `[…]` from a subject and ends a message body at a `---` line. drain's prompts ask for Conventional Commit messages, whose subjects never start with `[`, and say not to put a `---` line in a body.
  - **sandcastle's host worktrees** live in `.sandcastle/worktrees/` in the target repo, and nothing ignores that folder. drain adds `.sandcastle/` to the repo's `.git/info/exclude`.
- **One container per drain.** The container starts with the drain, serves every story and the feature review, and is removed when the drain ends. If a crash leaves one behind, the next `run` removes it.
  - In spike 2, on a Windows host, one container served 41 stories in a row.
  - A warm story in a 900-file pnpm monorepo reached its implementer in under 9 seconds, against a target of 30.
  - Most of that time is sandcastle's host git work and `docker exec` round trips, which a warm cache doesn't shorten.
- **One folder per story,** inside that container:
  - sandcastle clones the story branch into the folder once, and every step of the story works there. The folder is deleted when the story ends.
  - Each story also gets its own Claude configuration folder, so sessions never leak between stories.
  - When the story ends, anything it left running (a dev server, say) is stopped. Stories run one at a time, so drain stops every process in the container except its keep-alive process and the Gradle and Kotlin daemons. Marking a story's processes through their environment would miss one started with `env -i`.
- **Caches in Docker volumes, one set per repo.**
  - The volumes hold package caches (Gradle, Maven, npm, pnpm) and Gradle's build cache, which drain turns on inside the container.
  - They stay warm across stories and drains.
  - Keeping one set per repo means one repo's agents can't tamper with another repo's builds.
  - `node_modules` and `build/` are rebuilt for each story by the repo's setup command.
- **Images.** drain's npm package ships Dockerfiles for a `node` and a `jvm` base image, built on the host (there's no image registry in v1). A repo extends one in `.sandcastle-drain/Dockerfile`, and drain rebuilds the image when that file's hash changes.
- **The Claude token is the only credential inside the sandbox.**
  - The token comes from `claude setup-token` and is read from the host environment as `CLAUDE_CODE_OAUTH_TOKEN`. It is passed to `docker` by name, so its value never appears in a command line.
    - It never goes through an agent provider's `env`, because sandcastle writes that into the agent's command as `export NAME='value'`.
    - drain's provider ignores the variables sandcastle hands to `create()`. sandcastle reads them from the target repo's `.sandcastle/.env` and fills empty ones from drain's own environment, so a `GH_TOKEN=` line there would bring in the host's `GH_TOKEN`.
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
- **Committing what an agent leaves uncommitted,** instead of discarding it: rejected. Lenses are read-only, and the other steps commit their work as they go ([ADR 0004](0004-story-pipeline-and-loop-limits.md)). Whatever is left is build output or abandoned work, and the saved patch keeps it for a person to read.
- **Bringing commits back as a git bundle instead of patches:** deferred. A bundle carries commits exactly, empty ones and line endings included, and needs fewer `docker exec` calls. But drain would have to replace the sync that sandcastle's `run()` always performs. `am.keepcr` and the check after every agent call are enough for now.

## Open until the spikes pass

From [the rewrite plan](../rewrite-plan.md):
- **Spike 3** checks the self-test, and that the token stays off command lines.
- **Spike 6** runs the `jvm` image with Gradle on a Kotlin repo, cold and then warm.
