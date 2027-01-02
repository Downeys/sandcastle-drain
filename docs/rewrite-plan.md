# Rewrite plan

This file tracks where the rewrite of drain stands and the order of the remaining work. The decisions themselves are in [the ADRs](adr/). Tick items as they land, and delete this file when 0.6.0 ships.

Stages 1 to 3 are built by hand, in ordinary Claude Code sessions. From stage 4 on, drain builds itself.

## Stage 1: documents, spikes and repo setup

- [x] ADRs 0001 to 0008, `GLOSSARY.md`, `CLAUDE.md` and `.claude/rules/`
- [ ] **Spikes.** Each spike is a throwaway script on its own `spike/<name>` branch and is never merged. Its findings go into the ADR named after the arrow. A proposed ADR then becomes accepted, or changes.
  1. [x] **Layer-boundary lint**: find a tool that enforces the layers on TypeScript 7. If none works, fall back to a small script that checks imports. → [ADR 0002](adr/0002-onion-layers-and-composition-root.md)
  2. [x] **Docker provider on Windows**: → [ADR 0003](adr/0003-isolated-docker-sandbox-and-host-credentials.md)
     - Create a sandbox, make several agent calls in it, and run commands.
     - Get the commits back through `git am`, with correct line endings.
     - Reuse the container for a second story.
     - Time a warm story from its start to its implementer running. The target is under about 30 seconds.
     - Lead: in sandcastle 0.19, `createSandbox()` copies the repo in once, by cloning a git bundle over the story folder. After every `run()`, it applies the new commits to the host worktree with `git am --3way`. It also carries uncommitted and untracked files back.
  3. [x] **Credential self-test** in that container, including checking that the token stays off command lines. → [ADR 0003](adr/0003-isolated-docker-sandbox-and-host-credentials.md)
  4. [x] **Agent call settings**: → [ADR 0004](adr/0004-story-pipeline-and-loop-limits.md), [ADR 0007](adr/0007-compact-early-instead-of-splitting.md), [ADR 0008](adr/0008-token-ledger-and-experiment-labels.md)
     - Check that `--effort xhigh` and `--effort max` work in print mode.
     - Get token totals from the `result` event.
     - Get structured output from `Output.object` with zod 4 and retries.
     - Apply `compactAt` together with the `PreCompact` hook.
     - See how a compaction shows up in the stream.
     - See what a subscription-limit error looks like. One can't be triggered on demand, so this check may wait until one happens.
     - Lead, from spike 2 (sandcastle 0.19, with one folder per story):
       - Only the top-level `run()` takes `output`, and it makes and closes a sandbox for each call. `Sandbox.run()` has no `output`.
       - `resume()` failed until the session file was copied from the story's Claude folder to the host's session store. drain resumes with `--resume` in `claudeCode()`'s `extraArgs` instead, which finds the session in the story's Claude folder, so it needs no host session store ([ADR 0004](adr/0004-story-pipeline-and-loop-limits.md)).
       - sandcastle's per-call `usage` stays empty on an isolated provider. Claude's `result` event carries the token totals.
     - Lead, from spike 3: give `claudeCode()` no `env`. sandcastle writes it in front of drain's agent-call marker, and the provider then misses the agent call. drain's wrapper sets an agent call's variables after the marker.
  5. [x] **Four lenses in parallel** on one sandbox. If that isn't safe, run them one after another, or give each lens its own copy of the story folder. → [ADR 0004](adr/0004-story-pipeline-and-loop-limits.md)
     - Lead: sandcastle 0.19 has no lock around `run()`, and every run ends by syncing back to the host. So check that parallel sync-backs don't collide, and that lenses leave the working tree clean.
     - Leads, from spike 4:
       - The lenses share their story's Claude folder, where Claude Code writes `.claude.json` under a lock. Check that agent calls starting together don't collide.
       - One Opus agent call that filled a 200k context used about 15% of the five-hour window. Every agent call's `rate_limit_event` reports how much of the window is used.
  6. [x] **Kotlin**: the `jvm` image runs Gradle on a Kotlin repo, cold and then warm. → [ADR 0003](adr/0003-isolated-docker-sandbox-and-host-credentials.md)
  7. [ ] **GitHub sub-issues and blocked-by** through `gh api graphql`. This spike runs in stage 4, just before the GitHub tracker is built. → [ADR 0001](adr/0001-rewrite-as-a-cli-on-sandcastle.md)
- [x] **Repo setup**
  - Delete the 0.5.0 code: `src/`, `docker/`, `scripts/` and `.sandcastle-drain/.env.example`.
  - Clean up `package.json` (bin, files, scripts and dependencies).
  - Add `.sandcastle-drain/config.local.yaml` and `.sandcastle-drain/runs/` to `.gitignore`.
  - Clear 0.5.0's untracked leftovers (`dist/`, `.sandcastle/`, and the logs and worktrees in `.sandcastle-drain/`) once nothing in them is needed.
  - Set up TypeScript 7.1 or later, oxlint in type-aware mode, prettier, vitest, and dependency-cruiser for the boundary check ([ADR 0002](adr/0002-onion-layers-and-composition-root.md)).
  - Set up CI on Windows, macOS and Linux, with the Docker tests on Linux only.
  - Write a README for the new CLI, and drop the rewrite note from `CLAUDE.md`.
- [x] **TypeScript 7.1**: repo setup pinned `typescript` to `7.1.1-rc`, because 7.1 wasn't released yet. It's now pinned to 7.1.2, upgraded in a commit of its own.
- [x] **The walking skeleton's stories**, written as local stories in [`docs/features/walking-skeleton/`](features/walking-skeleton/) after the spikes.

## Stage 2: walking skeleton

This is the thinnest drain that runs end to end. `run <feature>` does the following:

- reads local stories, and keeps each story's status in its file
- runs the whole story pipeline and the feature review
- waits out the subscription limit
- delivers in `branch` mode, with a drain summary
- saves the ledger and the story-run state as it goes

A stub `claude` that replays a script stands in for the model, and a test sandbox provider runs sandcastle's sandbox commands in a temp folder on the host. So sandcastle's sync, drain's wrappers and the structured-output parsing run for real, on Windows, macOS and Linux. This stage also produces the end-to-end test.

The stage's stories are in [`docs/features/walking-skeleton/`](features/walking-skeleton/), built by hand one pull request per story, in number order.

- [x] Lay out the code by glossary section, with steps and agents as concepts ([ADR 0010](adr/0010-concept-folders-grouped-by-glossary-section.md))
- [x] The walking skeleton's stories, 01 to 17

## Stage 3: first real drain

Swap in real Claude, drain's Docker provider with its images, and the credential self-test. Then drain small features in two real repos.

The stage's stories are in [`docs/features/first-real-drain/`](features/first-real-drain/), built by hand one pull request per story, in number order.

- [ ] The first real drain's stories, 01 to 08
- [ ] **The first real drains.** Get a Claude token with `claude setup-token` first.
  - [ ] A throwaway TypeScript repo with a private GitHub remote, so the self-test's push check has a real remote. It shakes out the plumbing: first with cheap step settings, then with the defaults.
  - [ ] A private TypeScript and Kotlin monorepo:
    - Its `.sandcastle-drain/Dockerfile` extends the `jvm` image, which holds Node 26 and JDK 25. It adds Terraform 1.17 and Playwright's Chromium. pnpm 12.25.1 comes through Corepack, and Gradle 9.9.3 through its wrapper.
    - Its full checks leave out the API test that runs `docker build`, since checks get no Docker ([ADR 0004](adr/0004-story-pipeline-and-loop-limits.md)).
    - A TypeScript-only feature first, then a Kotlin feature in its API, which proves the `jvm` image.
  - [ ] If a real limit hit happens, check from its transcript that its `rate_limit_event` says `rejected` (walking skeleton story 17).
  - [ ] Measure a warm `pnpm install` with the store on the cache volume, which pnpm copies from rather than hard-linking (story 01).

Decided before the stories were written:

- **Both images in this stage.** From stage 4, drain's own sandbox has no Docker, so only CI on Linux could test work on the images.
- **The `jvm` image is built on the `node` image,** since the monorepo needs Node and a JDK in one image. Both are on Debian trixie, Node 26 brings no Corepack of its own, and Claude Code is pinned to one exact version ([ADR 0003](adr/0003-isolated-docker-sandbox-and-host-credentials.md)).
- **One drain per repo at a time.** A leftover drain container is removed once the drain that started it has ended ([ADR 0003](adr/0003-isolated-docker-sandbox-and-host-credentials.md)).
- **Signing:** sandcastle's `git am` signs nothing. drain's own squash and merge commits follow the user's git config, read at startup before drain adds its own `GIT_CONFIG_*` entries ([ADR 0006](adr/0006-feature-branches-and-delivery-modes.md)).
- **An unusable Claude token stops the drain,** and drain says how to renew it ([ADR 0004](adr/0004-story-pipeline-and-loop-limits.md)).
- **Every agent call's idle timeout is 900 s,** longer than Claude Code's longest Bash command ([ADR 0004](adr/0004-story-pipeline-and-loop-limits.md)).
- **The self-test needs an `origin` remote** until stage 4 decides otherwise.
- **The Docker tests** are a suite of the Docker provider's own and one Docker end-to-end test, with the stub `claude` in a test image. The `AgentRunner` contract's suite stays on the test provider.
- **0.6.0's Kotlin proof stays the Kotlin/Gradle repo** whose remote drain doesn't support (see [0.6.0](#060)).

Where the walking skeleton's leftovers for this stage went:

- Story 05: sandcastle doesn't stop the agent's process after an idle timeout → story 05. Its recovery text when `git am` fails → story 08, which keeps all of sandcastle's output off the terminal.
- Story 12: the lens copies' folder must stay writable → story 03.
- Story 15: the `_feature-review` sandbox id → story 03.
- Story 17: the container stays up through a wait for the subscription limit → story 02. The `rejected` status of a real limit hit → the first real drains, above.

## Stage 4: dogfood

drain builds drain from local stories in `docs/features/`.

At first, drain delivers in `branch` mode and the pull request is opened by hand. The first dogfooded feature adds `pr` mode. After that, these come in any order:

- the GitHub tracker
- resume and `--restart`
- `status`
- `report`
- `init`, with the published JSON Schema for `config.yaml`
- `doctor`, which runs the self-test too
- `merge` mode
- config overrides: `config.local.yaml` and `--set`
- prompt overrides
- experiment labels (`--label`)
- pruning old transcripts

Story 16 leaves this to resume: a drain that stops before its end writes no drain summary, so resume decides how an interrupted drain hands over.

Story 17 leaves this to resume: a drain stopped during a wait for the subscription limit. Its story stays in progress.

Stage 3 leaves these to stage 4:

- Resume: a drain stopped by an unusable Claude token. Its story stays in progress, at its last completed step.
- The self-test's rule for a repo with no remote, or with a remote that drain doesn't support, such as the Kotlin/Gradle repo's for 0.6.0. Until then, `run` refuses a repo with no `origin`.

## 0.6.0

0.6.0 ships when drain has drained one of its own features and one feature in a Kotlin/Gradle repo. drain doesn't support that repo's remote. So that feature uses local stories and `branch` mode, and nothing is pushed. [ADR 0006](adr/0006-feature-branches-and-delivery-modes.md) assumes the base branch is `main`, so check that repo's default branch before its drain.
