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
       - `resume()` failed until the session file was copied from the story's Claude folder to the host's session store. That store defaults to `~/.claude/projects`, so drain should give `claudeCode()` a `sessionStorage.hostProjectsDir` of its own.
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

Swap in real Claude, the Docker provider and the credential self-test. Then drain a tiny feature in a throwaway TypeScript repo.

Things the walking skeleton's stories leave to this stage:

- Story 05: sandcastle doesn't stop the agent's process after an idle timeout. drain's Docker provider must stop it before the clean-up of the run that brings the commits back.
- Story 05: when its `git am` fails, sandcastle prints a recovery message to stderr with its own instructions, which don't fit drain. Decide what a real drain shows instead.
- Story 12: the lens copies go in the folder that holds the story's clone, beside it. drain's Docker provider must keep that folder writable.
- Story 15: the feature review's sandbox id is `_feature-review`. A Docker provider that builds a container or other name from it must accept a leading `_`.
- Story 17: no recording shows a `rate_limit_event` at a real limit hit. Check that it says `rejected`, from the transcript of the first real hit.
- Story 17: drain's Docker provider must keep the container up through a wait for the subscription limit, which can last days.

Decide how signing works with sandcastle's sync. `git am` honours `commit.gpgSign`, so for a user who signs, every commit sandcastle brings back is signed on the host, and a key with a passphrase could ask for it in the middle of a drain.

## Stage 4: dogfood

drain builds drain from local stories in `docs/features/`.

At first, drain delivers in `branch` mode and the pull request is opened by hand. The first dogfooded feature adds `pr` mode. After that, these come in any order:

- the GitHub tracker
- resume and `--restart`
- `status`
- `report`
- `init`, with the published JSON Schema for `config.yaml`
- `doctor`
- `merge` mode
- config overrides: `config.local.yaml` and `--set`
- prompt overrides
- experiment labels (`--label`)
- pruning old transcripts

Story 16 leaves this to resume: a drain that stops before its end writes no drain summary, so resume decides how an interrupted drain hands over.

Story 17 leaves this to resume: a drain stopped during a wait for the subscription limit. Its story stays in progress.

## 0.6.0

0.6.0 ships when drain has drained one of its own features and one feature in a Kotlin/Gradle repo. drain doesn't support that repo's remote. So that feature uses local stories and `branch` mode, and nothing is pushed. [ADR 0006](adr/0006-feature-branches-and-delivery-modes.md) assumes the base branch is `main`, so check that repo's default branch before its drain.
