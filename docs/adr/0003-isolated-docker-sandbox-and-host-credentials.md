---
status: accepted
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
    - drain adds `commit.gpgSign=false` the same way, so the commits that `git am` applies aren't signed ([ADR 0006](0006-feature-branches-and-delivery-modes.md)).
  - **A check after every agent call.** A failed sync doesn't throw.
    - `run()` resolves with fewer commits, and the patches stay in the host worktree. `git am` stops at the first patch that fails, and sandcastle's next sync retries the same patches.
    - So after each agent call, drain compares the tree of the story branch on the host with the tree at HEAD in the sandbox.
    - sandcastle 0.20 also syncs after an agent call fails, but says nothing when that sync fails, and doesn't sync after a call goes silent. So after a failed call, drain first brings back the rest of its commits with a run of a command that does nothing ([ADR 0004](0004-story-pipeline-and-loop-limits.md)), then compares.
    - If they differ, the story needs a human. drain saves the sandbox's commits since it opened as a `git format-patch` series in the story run's logs, and the reason names that file. sandcastle's host worktree is left as sandcastle leaves it.
    - A failed sync that sandcastle does report, with a `SyncError` or `SyncOutPathError`, counts as a difference too, rather than stopping the drain.
  - **A clean working tree after every agent call.** sandcastle also carries uncommitted and untracked files back, and applies them again after every later call, which breaks the story's next sync.
    - sandcastle has no hook between the agent's exit and the sync, so drain wraps each agent's command.
    - Once the agent exits, the wrapper saves anything left uncommitted as a patch for the story run's logs, then discards it.
    - Ignored files, such as `node_modules`, stay.
  - **What patches lose.** An empty commit is dropped. `git am` strips a leading `[…]` from a subject and ends a message body at a `---` line. drain's prompts ask for commit messages in the target repo's conventions, and say never to start a subject with `[` or put a `---` line in a body.
  - **sandcastle's host worktrees** live in `.sandcastle/worktrees/` in the target repo, and nothing ignores that folder. drain adds `.sandcastle/` to the repo's `.git/info/exclude`, and `.sandcastle-drain/runs/`, where it keeps each drain's logs.
- **One container per drain.** The drain container starts before the drain's first story, serves every story and the feature review, and is removed when the drain ends.
  - drain labels it with the repo, the drain, and the host and process that started it. If a crash leaves one behind, the next `run` removes it once that process has ended. While the process is still running, `run` refuses to start, so a repo has one drain at a time.
  - It runs with `--restart unless-stopped`. A wait for the subscription limit can last days, and a Docker restart in that time brings the container back with its story's folder and Claude sessions. A drain whose container is gone stops, with its story in progress.
  - In spike 2, on a Windows host, one container served 41 stories in a row.
  - A warm story in a 900-file pnpm monorepo reached its implementer in under 9 seconds, against a target of 30.
  - Most of that time is sandcastle's host git work and `docker exec` round trips, which a warm cache doesn't shorten.
  - In spike 6, a warm story in a Kotlin repo on Gradle 7.6 reached its implementer in about 6 seconds. The first story on a new cache volume took 89 seconds, and the first story of a later drain took 14.
- **One folder per story,** inside that container:
  - sandcastle clones the story branch into the folder once, and every step of the story works there. The folder is deleted when the story ends.
  - Each story also gets its own Claude configuration folder, so sessions never leak between stories.
  - Each lens in a review round works in its own lens copy, a detached worktree in the story's folder ([ADR 0004](0004-story-pipeline-and-loop-limits.md)).
  - When the story ends, anything it left running (a dev server, say) is stopped. Stories run one at a time, so drain stops every process in the container except its keep-alive process and the Gradle and Kotlin daemons. Marking a story's processes through their environment would miss one started with `env -i`.
  - **The Gradle and Kotlin daemons serve every story.** In spike 6, they outlived each story, and the next story's first build reused them from its own folder.
    - They take a lot of memory. With Gradle 7.6's defaults, the Gradle daemon grew to 1.4 GB and the Kotlin daemon to 0.8 GB.
    - Gradle keeps its daemon registry on the cache volume. The next drain's container finds the old daemons stopped and starts new ones, at no measurable cost.
- **sandcastle's per-run git setup runs under `flock`.** At the start of every `Sandbox.run()`, sandcastle runs `git config --global` three times, for `safe.directory`, `user.name` and `user.email`.
  - Lenses run in parallel ([ADR 0004](0004-story-pipeline-and-loop-limits.md)), and runs that start together collide on `~/.gitconfig.lock`. In spike 5, 1 run in 80 failed this way, before its agent started.
  - drain's provider runs those commands under `flock` on a lock file in the container. Then none of 240 runs failed, and rounds took no longer.
  - Serializing the `docker exec`s on the host worked too, but added about 2 s to every round of four.
  - The provider recognizes the commands by their `git config --global ` prefix. A sandcastle upgrade must be checked against that. sandcastle 0.20 words them as 0.19 did.
  - Each run adds a `safe.directory` entry, so `~/.gitconfig` grows by one line per run. The container lasts one drain, so that doesn't matter.
- **Caches in Docker volumes, one set per repo.**
  - The volumes hold package caches (npm, pnpm, Corepack and Gradle) and Gradle's build cache, which drain turns on inside the container. Maven's local repository joins them when a Maven repo needs it.
  - They stay warm across stories and drains.
  - pnpm can't hard-link from a store on another filesystem, so it copies packages from the volume into each story's `node_modules`.
  - Keeping one set per repo means one repo's agents can't tamper with another repo's builds.
  - `node_modules` and `build/` are rebuilt for each story by the repo's setup command.
  - **Gradle's user home is on the volume.** At the start of every drain, drain writes its own `gradle.properties` there, which outranks the repo's:
    - `org.gradle.caching=true` turns the build cache on.
    - `org.gradle.java.installations.paths` lists every JDK in `/opt/java`, so Gradle finds the toolchain a repo asks for. In spike 6, that worked even though the repo turned toolchain auto-detection off.
  - **In spike 6's Kotlin repo,** which has 354 MB of dependencies:
    - The first story filled the volume with 1.2 GB: the Gradle distribution, the dependencies and Gradle's own caches.
    - In a warm story, the build cache served setup's compiles, and the tests and formatter of the first check, so setup and that check took about 1 second each. The cache works across story folders.
    - A warm story's first check therefore doesn't run tests whose code matches an earlier build. They run again once the story changes code.
    - A check after an edit, as the fix loop runs it, took 5 seconds.
- **Images.** drain's npm package ships Dockerfiles for a `node` and a `jvm` base image, built on the host (there's no image registry in v1). A repo extends one in `.sandcastle-drain/Dockerfile`, and drain rebuilds the repo's image when that file or the base image changes.
  - Both images are built on Debian trixie, so git and the shell tools that sandcastle and drain run are the same in each. The spikes ran on bookworm, which has since left Debian's regular security support.
  - **The `node` image** holds Node 26, Corepack installed from npm (Node 25 and later don't ship it), and Claude Code.
    - Claude Code is pinned to one exact version, with its auto-updater off. drain parses its stream, so an upgrade is checked against the stub's recorded events, as a sandcastle upgrade is.
    - It has no gh, bubblewrap or socat. Subprocess scrubbing, which needs the last two, is deferred (see below).
  - **The `jvm` image** is the `node` image plus Temurin JDKs 17, 21 and 25 in `/opt/java/<version>`. A repo that builds TypeScript and Kotlin needs both runtimes in one image, and the two images share drain's user, folders and cache settings. In spike 6, the three JDKs on Debian made a 1.3 GB image.
    - JDK 17 is `JAVA_HOME`, so the Gradle daemon runs on it. It's the one JDK that every Gradle from 7.3 to 9.x supports: Gradle 9 needs 17 or later, and Gradle before 8.5 doesn't support 21.
    - A newer daemon JDK can break a tool that runs inside the daemon. In spike 6, a Kotlin repo on Gradle 7.6 passed its checks with the daemon on JDK 21, but its formatter (ktfmt 0.43) failed on JDK 25.
    - The build cache can hide such a break. Spotless doesn't count the daemon's JDK among its inputs, so a check on JDK 25 first passed with the formatter's result cached under JDK 21. After a change to the image's JDKs, a check on unchanged code can pass from the cache, and the break shows only once a story changes a file.
    - The image sets `LANG=C.UTF-8`, because JDK 17 and older take their default charset from the locale.
  - **A repo adds a JDK** by copying it into `/opt/java/<version>` in its Dockerfile, and Gradle finds it as a toolchain (see the caches above). Spike 6's repo added JDK 11 this way, for 280 MB. A repo that needs another daemon JDK sets `JAVA_HOME` there too.
  - Gradle 7.6 can also download a missing toolchain itself. The JDK lands on the cache volume, and later drains reuse it. Gradle 8 and later do this only through a resolver plugin in the repo's settings.
- **The Claude token is the only credential inside the sandbox, and only agent calls get it.**
  - The token comes from `claude setup-token` and is read from the host environment as `CLAUDE_CODE_OAUTH_TOKEN`. Without it, `run` refuses to start. A token that Claude Code refuses stops the drain ([ADR 0004](0004-story-pipeline-and-loop-limits.md)).
  - drain passes it by name (`-e CLAUDE_CODE_OAUTH_TOKEN`), and only to the `docker exec` that runs an agent call.
    - Its value never appears in a command line.
    - Setup, checks and sandcastle's own git work never have it.
    - Spike 3 looked for the token in every command line on the host and in the container, in Docker's exec records, and in the sandbox's files, Claude's session files included. It found the token in none of them.
  - **Not at `docker run`.** Docker stores the value in the container's config, where `docker inspect` shows it, and every process in the container inherits it.
  - **How the provider knows the agent call.** sandcastle's `exec()` doesn't say which command is the agent call. drain's wrapper puts a marker line first in the agent's command, and the provider passes the token to the exec whose command starts with that line.
    - The run that brings a failed call's commits back is no agent call, and has no marker, so it never gets the token.
  - **Nothing goes through an agent provider's `env`.**
    - sandcastle writes that `env` into the command as `export NAME='value'`, in front of the marker. The provider would then miss the agent call, and every value would show in a command line.
    - drain's wrapper sets an agent call's variables itself, after the marker.
  - drain's provider ignores the variables sandcastle hands to `create()`. sandcastle reads them from the target repo's `.sandcastle/.env` and fills empty ones from drain's own environment, so a `GH_TOKEN=` line there would bring in the host's `GH_TOKEN`.
  - **What an agent call still exposes.**
    - Claude Code keeps the token out of its Bash tool's environment. So code that reads only its own environment, as most token stealers do, gets nothing, even when the agent runs it.
    - That holds for the Gradle and Kotlin daemons too, which drain keeps running between stories. In spike 6, the daemons an agent started from its Bash tool held no token.
      - They keep that call's other Claude Code variables into later stories, `CLAUDE_CODE_MESSAGING_TOKEN` among them.
      - That token goes with the session's messaging socket, and the session has ended by then.
    - But Claude's own process holds the token, and any process running as the same user can read it from `/proc/<pid>/environ`. That includes the tests and installs the agent runs, and anything setup left running.
    - drain accepts that for this one token: it reaches Claude, not the code host or the tracker.
  - Git pushes, signing, pull requests and tracker calls all happen on the host.
  - Inside the sandbox, git runs with `GIT_CONFIG_NOSYSTEM=1`, `GIT_TERMINAL_PROMPT=0` and an empty `credential.helper`. The empty helper is set through `GIT_CONFIG_*` in the container's environment. Git reads that after every config file, so it also clears a helper an agent writes into its global config.
  - The network stays open, so agents can reach package registries and documentation.
- **Self-test.** `doctor` runs it, and so does every `run` before its first story. It runs inside the sandbox as an agent call would, with the agent call's user and environment, and takes about a second. It checks that:
  - a `git push --dry-run` to the repo's real remote, `origin`, fails for lack of credentials. GitHub asks for credentials before any push, so this holds for a public repo too. Until drain decides how to run on a repo with no remote, or with one it doesn't support, it refuses a repo with no `origin`.
  - `git credential fill` returns nothing for that remote's host
  - `gh auth status` fails
  - Docker is out of reach: no Docker socket, no `DOCKER_HOST`, no `docker` command, and no daemon on `host.docker.internal` ports 2375 and 2376
  - no token variable other than `CLAUDE_CODE_OAUTH_TOKEN` is set, and no `SSH_AUTH_SOCK`
  - nothing from the host is visible:
    - no mount but Docker's own (`/etc/hosts` and the like, and `docker-init`) and the cache volume
    - none of Docker Desktop's host paths
    - no credential files in the agent's home. A repo's own Dockerfile could add one. The check looks for:
      - `~/.git-credentials`, `~/.netrc`, `~/.ssh/id_*`, gh's `hosts.yml`, `~/.docker/config.json` and `~/.npmrc`
      - Maven's `~/.m2/settings-security.xml`, and a `~/.m2/settings.xml` that holds a `<password>`, `<privateKey>` or `<passphrase>`
      - a `gradle.properties`, in Gradle's user home or in `~/.gradle`, with a key whose name contains `passw`, `secret`, `token`, `credential` or `key`. The check reports the key's name, never its value.

  If any check finds access, or can't tell, `run` refuses to start. A check can't tell when, for example, the push fails for another reason, such as no network.

  Spike 3 tested each check against a container that had that access, including the host's real GitHub token. Every check found it. Spike 6 ran the self-test in the `jvm` image, where it passed, and tested the Maven and Gradle files the same way.

  `git ls-remote origin` would prove nothing here, for two reasons: sandcastle points `origin` at a bundle it deletes after cloning, and a public repo answers `ls-remote` without credentials.

## Considered options

- **A container per story:** rejected. It isolates stories more simply, but every story would start with cold daemons and toolchains.
- **A `jvm` image beside the `node` image, rather than built on it:** rejected. A repo that builds TypeScript and Kotlin would have to add one runtime to the other's image itself.
- **sandcastle's bind-mount Docker provider:** rejected for the Windows problems above, and because it exposes host files to agents.
- **The seatbelt and bubblewrap sandboxes:** deferred. They avoid Docker, but each would need its own cache and credential handling.
- **Running drain itself in a container:** rejected. drain holds the git and tracker credentials, and those must stay out of reach of the agents.
- **Committing what an agent leaves uncommitted,** instead of discarding it: rejected. Lenses are read-only, and the other steps commit their work as they go ([ADR 0004](0004-story-pipeline-and-loop-limits.md)). Whatever is left is build output or abandoned work, and the saved patch keeps it for a person to read.
- **Bringing commits back as a git bundle instead of patches:** deferred. A bundle carries commits exactly, empty ones and line endings included, and needs fewer `docker exec` calls. But drain would have to replace the sync that sandcastle's `run()` always performs. `am.keepcr` and the check after every agent call are enough for now.
- **Passing the token at `docker run`:** rejected. Every process in the container would get it, setup's install scripts included, and `docker inspect` shows it.
- **A second user for setup and checks:** rejected.
  - It hides the agent call's processes from whatever setup leaves running, but not from the code the agent runs itself.
  - It costs a shared group, `umask 002` on every command, a git config file per story, and sandcastle's copies running as the other user.
- **Claude Code's subprocess scrubbing** (`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`): deferred.
  - It runs each Bash command in Claude Code's own bubblewrap sandbox, where Claude's process is out of sight. So the code an agent runs can't read the token.
  - It needs bubblewrap and socat in the images.
  - It needs a list of allowed tools in place of sandcastle's `--dangerously-skip-permissions`.
  - It needs `--security-opt systempaths=unconfined` on drain's container, because Claude Code's bubblewrap writes to `/proc/sys`.
  - Spike 3 tried it by hand only.
