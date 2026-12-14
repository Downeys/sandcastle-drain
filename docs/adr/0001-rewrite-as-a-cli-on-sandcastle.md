---
status: accepted
---

# Rewrite drain as a CLI on sandcastle

drain 0.5.0 had these limits:

- It drained GitHub issues through a ten-label state machine, and opened and auto-merged one pull request per issue.
- It shipped its own review principles.
- It ran agents in a bind-mounted Docker sandbox that misbehaved on Windows.
- It understood only npm, pnpm and yarn repos.
- It ran every agent at Claude Code's default `medium` effort and kept no token counts.

Since then, sandcastle (0.19) has taken over much of what drain built for itself: isolated sandbox providers, structured output with retries, effort per call, and session resume.

drain is rewritten from scratch rather than evolved, because most of 0.5.0's code supports exactly the parts being replaced: the label state machine, per-issue merging and the bind mount. The rewrite is clean-room, with no code taken from any other project. The name, npm package and repository stay, and the old code lives on at tag `v0.5.0`.

## Shape

- drain is a global CLI (`npm i -g sandcastle-drain`) run inside the target repo. A CLI can drive a repo in any language, which a TypeScript library can't.
- It is built on sandcastle, pinned to an exact version because sandcastle's API moves quickly.
- Its commands are:
  - `init`: writes config and proposes the checks it finds in the repo, never inventing any.
  - `doctor`
  - `run <feature>`
  - `status`
  - `report`
- What drain keeps in the target repo lives in `.sandcastle-drain/`:
  - `config.yaml`, validated against a published JSON Schema
  - `config.local.yaml`, personal overrides (gitignored)
  - `prompts/<role>.md`, to override a step's prompt
  - `Dockerfile`, which extends a base image
  - `runs/`, the ledger (gitignored)

## Any language, any tracker

- The target repo supplies its own checks, setup command and sandbox image ([ADR 0003](0003-isolated-docker-sandbox-and-host-credentials.md)). drain ships base images for Node and JVM repos.
- Agents follow the target repo's own Claude configuration (`CLAUDE.md`, `.claude/`). drain bundles no coding principles. `doctor` warns when a repo has neither `CLAUDE.md` nor `AGENTS.md`.
- Trackers sit behind one contract, and v1 ships two:
  - **Local stories:** Markdown files with frontmatter in `docs/features/<slug>/`.
  - **GitHub:** a feature is a parent issue, its stories are sub-issues, and blocked-by relations are dependencies. Spike 7 in [the rewrite plan](../rewrite-plan.md) confirms how to read them.
- You name the feature on the command line. There is no queue label.
- When a story starts, its tracker shows it in progress. When it ends, it moves to a configurable drained status or to needs human, with one comment saying why.
  - For local stories, the comment is a dated drain note under the story file's `## Drain notes` heading, which drain leaves out of the story's text.
  - Each status write is compare-and-set: drain moves a story only from the status it expects. A person's edit made during a drain wins, and drain says it didn't write.

## Not in v1

Each of these waits until someone needs it:

- the visual-iteration engine (its users stay on 0.4.x or 0.5.x)
- Linear and Jira trackers
- agents other than Claude Code, since each needs its own token parsing and settings
- a standalone binary (v1 needs Node 24)
- API-key billing for unattended cloud runs (v1 uses a subscription token)
- sandboxes other than Docker ([ADR 0003](0003-isolated-docker-sandbox-and-host-credentials.md))

0.6.0 ships once drain has drained one of its own features and one feature in a Kotlin/Gradle repo.

## Considered options

- **A library, as 0.5.0 also was:** rejected, because a CLI serves repos in any language.
- **Driving Claude Code or the Agent SDK directly:** rejected. sandcastle already does this work across several sandbox providers: it moves code into a sandbox and commits back out, validates structured output, and resumes sessions.
