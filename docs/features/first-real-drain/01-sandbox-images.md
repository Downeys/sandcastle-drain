---
title: Build drain's sandbox images, and a repo's extension of one
status: drained
dependencies: []
---

drain's agents and checks run in a Docker container, so drain needs a sandbox image that holds what a target repo builds with ([ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md)). drain's npm package ships Dockerfiles for two base images, `node` and `jvm`, which drain builds on the host, since v1 has no image registry. A repo that needs more extends one in `.sandcastle-drain/Dockerfile`. This story builds the images. Story 02 starts the drain container from them.

## Acceptance criteria

- drain's package ships a Dockerfile for each base image. Both are built on Debian trixie, so git and the shell tools that sandcastle and drain run are the same in each.
- The `node` image holds:
  - Node 26, and Corepack at a pinned version, installed from npm, since Node 25 and later don't ship it
  - git, `flock`, procps, curl and ca-certificates
  - Claude Code at one exact version, installed for a non-root user, `agent`, with its auto-updater off
  - `/stories`, where each story's folder goes, and `/home/agent/.cache/drain`, where the cache volume goes. Both are owned by `agent`, so a new cache volume starts out owned by `agent`.
  - npm's cache, Corepack's home, pnpm's store and Gradle's user home, all on the cache volume. pnpm's store is there from pnpm 11, which reads `pnpm_config_store_dir`.
  - no gh, bubblewrap or socat
- The `jvm` image is the `node` image plus Temurin JDKs 17, 21 and 25 in `/opt/java/<version>`. JDK 17 is `JAVA_HOME` and comes first on `PATH`, and `LANG` is `C.UTF-8`. So a repo that builds TypeScript and Kotlin needs only the `jvm` image.
- A base image's tag is `sandcastle-drain-<name>:<hash>`, where the hash is the first 12 hex digits of a sha256. For the `node` image, that's its Dockerfile's sha256. The `jvm` image is built on the `node` image's exact tag, which drain passes as a build argument, so its hash covers its Dockerfile and that tag. drain builds an image only when its tag is missing.
- A target repo's `.sandcastle-drain/Dockerfile` extends a base image. Its last stage starts `FROM sandcastle-drain-node` or `FROM sandcastle-drain-jvm`, and drain builds that base first. drain refuses a Dockerfile whose last stage starts from anything else, and names the file.
- drain tags the base `:latest` before it builds the repo's image, so the `FROM` line gets the base this version of drain ships. It builds the repo's image with `.sandcastle-drain/` as its build context, and tags it `sandcastle-drain-repo-<key>:<hash>`. That hash covers the repo's Dockerfile and the base image's id, so a change to either rebuilds the repo's image.
- A repo's key is its folder's name, lowercased, with each character but `a`–`z` and `0`–`9` replaced by `-` and cut to 64 characters, then `-` and the first 8 hex digits of the sha256 of the folder's real path.
- A repo with no `.sandcastle-drain/Dockerfile` gets the `node` image as its sandbox image.
- drain says which image it's building as each build starts, and how long each build took. A build that fails names the image and gives the end of Docker's output.
- The README's "In your repo" section documents the two images, what each holds, and how a repo extends one: the `FROM` line, `USER root` for system packages and then back to `USER agent`, and a JDK copied into `/opt/java/<version>`.
- Docker tests run under `test/config/isolate-host.ts`, as `npm test` does. `DOCKER_CONFIG` is set to the real `~/.docker` before `HOME` moves, and `CLAUDE_CODE_OAUTH_TOKEN` to a fake. So no test sees the host's git config or its real token.
- A Docker test builds both base images, and a repo image that adds JDK 11 from `eclipse-temurin:11-jdk`. It checks what each holds: the versions of Node, Corepack, Claude Code and each JDK, `JAVA_HOME`, `LANG`, the `agent` user, `flock`, the cache settings, and who owns the folders. A second build with nothing changed builds nothing.

## Seams under test

- **Naming the images**, as unit tests of a function from Dockerfiles and a repo's path to tags: catches a hash that misses an input, a key that Docker refuses, and a last stage that names no base image; misses Docker.
- **Building the images**, in a Docker test: catches what an image holds, and a build that runs when it shouldn't or doesn't when it should.

## Notes

- The Dockerfiles go in `src/infrastructure/sandbox-image/dockerfiles/`. `dockerfiles/` is a new kind folder, so it goes in `.claude/rules/file-layout.md` and in its check in the same change ([ADR 0010](../../adr/0010-concept-folders-grouped-by-glossary-section.md)), and `postbuild` copies it into `dist/` beside the prompts.
- Starting points: the jvm `Dockerfile` and `images.ts` on the local `spike/kotlin-gradle` branch, and the node `Dockerfile` on `spike/credential-self-test`, without its gh, bubblewrap, socat and second user.
- The spikes built on bookworm, which has since left Debian's regular security support. Trixie has a newer git and the same tools, and the Docker test checks the ones that sandcastle and drain run.
- Pin Claude Code at the latest version on the day the story is built (2.1.358 on 2026-12-24). Bump it in a commit of its own, after checking the stub's recorded events against the new version, as for sandcastle. drain parses Claude Code's stream, and an unpinned image would hold whatever version was current when each machine first built it.
- `docker build --build-context` would pin a repo's base exactly, but it needs BuildKit, which Colima's Homebrew Docker may lack. Tagging the base `:latest` before each repo build works on every Docker that ADR 0003 names.
- Corepack's download prompt would hang a `docker exec` that has no TTY, so the image sets `COREPACK_ENABLE_DOWNLOAD_PROMPT=0`.
- pnpm 10 and older read `npm_config_store_dir`, and npm 11 warns about that variable on every command, in check output and agent sessions. So only pnpm 11 and later keep their store on the cache volume.
- A Docker name allows `.` and `_` only between letters or digits, so the key keeps neither. An image's name can't run past 255 characters, hence the cut.
- The base images start from tags that move: `node:26-trixie-slim` and `eclipse-temurin:<n>-jdk`. A machine keeps the patch versions it first built with until a Dockerfile changes. drain parses nothing they print, so only Claude Code and Corepack are pinned.
- A repo's image is rebuilt only when its Dockerfile or its base changes, not when a file the Dockerfile copies does. The README says so, and says to copy named files, since `.sandcastle-drain/` also holds `runs/`.
- pnpm can't hard-link from a store on another filesystem, so it copies packages into each story's `node_modules`. The first real drains measure a warm install. If it's slow, the story folders can move onto the cache volume.
- Maven's local repository stays off the cache volume until a Maven repo needs it.
- CI's Docker job builds the images on every run, with no cache. Measure the job's time, and add buildx's GitHub Actions cache only if it passes about 10 minutes.
