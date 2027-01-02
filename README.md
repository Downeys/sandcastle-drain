# sandcastle-drain

drain is a CLI that turns a feature's stories into reviewed, tested commits on a feature branch. Its Claude Code agents work in a Docker sandbox built on [`@ai-hero/sandcastle`](https://github.com/mattpocock/sandcastle).

> [!IMPORTANT]
> **drain 0.6.0 is being rewritten from scratch.** So far, `drain run <feature>` checks your config and a feature's local stories, and then says that drain's sandbox arrives in stage 3. Until then, only drain's own tests run each ready story's setup and implementer with its step settings, through sandcastle with a stub `claude`, run the full checks and the fixer until they pass, review each green story with its lenses in parallel and triage their findings, have the polisher resolve the findings routed to it and run the full checks and the fixer again, re-review what the polish changed up to twice, wait out the subscription limit and resume each agent call it stops, land each drained story on the feature branch, keep each story's status in its file, save each story run's state after every step, record every agent call and check run in the drain's [ledger](#the-ledger), and write a [drain summary](#the-drain-summary) when the drain ends. This README describes the design that the rewrite is building. The version on npm is 0.5.0, which drains GitHub issues labelled `sandcastle` into one pull request each. Its code and README are at tag [`v0.5.0`](https://github.com/Downeys/sandcastle-drain/tree/v0.5.0).

## How it works

You describe a feature as stories, each with its acceptance criteria. `drain run <feature>` drains the feature's ready stories one at a time, in dependency order. Each story goes through these steps:

1. **Implement.** The implementer builds the story test-first and commits after every green slice.
2. **Fix loop.** Your repo's checks run. While they fail, the fixer fixes, until the checks pass, the same failure repeats, or the fixer has tried five times.
3. **Review.** Lenses review the story's changes in parallel: completeness against the acceptance criteria, conventions, security, and UI/UX when UI files changed. Each lens reads its own copy of the story's code, and nothing it writes there reaches the story. Triage routes each finding by its category, in code: to the polisher, to a person, or nowhere. A lens that fails, or returns no valid findings, leaves its story needing a human.
4. **Polish.** The polisher fixes each finding routed to it, or declines it with a reason, and the checks run again. Up to two re-reviews follow, each covering only what changed since the round before. Conventions and security always look again, and any other lens only if one of its findings went to the polisher. Each lens checks whether its earlier findings are resolved. One that the polisher said it fixed but isn't goes back to the polisher. One it declined isn't reopened, and stays with a person unless its lens reports it resolved.
5. **Drain.** The story lands on the feature branch as one commit.

A story that needs a person's decision stops there. drain skips the stories that depend on it and carries on with the rest. After the last story, when the drain drained one, a feature review looks over the whole feature once: completeness against the feature's description, conventions and security. Its polish, when it changes something and the checks pass, lands on the feature branch as one more commit.

drain makes the feature branch's commits on your machine, as your git identity, and signs them whenever your git config signs commits. It never checks the feature branch out, so your own checkout stays as it was, and it refuses to start while a worktree has the feature branch checked out.

The delivery mode decides how the feature reaches people:

- `branch` leaves the feature branch in your local repo and pushes nothing. The [drain summary](#the-drain-summary) lists what's left for you.
- `pr`, the default, opens a draft pull request after the first drained story, and marks it ready after the feature review. drain never merges it.
- `merge`, for personal repos, does the same and then merges the pull request.

By default every step runs Claude Opus 5.5 at `high` effort or more, so a drain uses a lot of your subscription. You can change each step's model, effort and limits. When your subscription's limit is reached, drain waits for the reset, then resumes the agent call it stopped. An interrupted drain resumes at the last step that finished.

## The sandbox and your credentials

- Agents and checks run in a Docker container that drain manages. Nothing from the host, the machine drain runs on, is mounted in it. The repo goes in as a git bundle, and commits come back as patches.
- The only credential inside the container is your Claude token, and only agent calls get it. Pushes, pull requests and tracker updates happen on the host.
- Before the first story of every drain, a self-test checks from inside the sandbox that an agent can't push, can't use your GitHub login and can't reach Docker. If any check finds access, drain refuses to start.

## Commands

| Command               | What it does                                                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `drain init`          | Writes `.sandcastle-drain/config.yaml` and proposes the checks it finds in your repo. It never invents a check.            |
| `drain doctor`        | Checks that drain can run in your repo, self-test included, and warns if the repo has neither `CLAUDE.md` nor `AGENTS.md`. |
| `drain run <feature>` | Drains the feature's ready stories, then runs the feature review.                                                          |
| `drain status`        | Shows where a feature's stories stand.                                                                                     |
| `drain report`        | Sums up time and tokens per story and step, and compares drains by experiment label.                                       |

## In your repo

drain keeps what it needs in `.sandcastle-drain/`:

| Path                | What it holds                                                                                                                                                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config.yaml`       | Your [checks and setup command](#checks), the delivery mode, [the lenses](#lenses) and [each step's settings](#step-settings). A published JSON Schema validates it.                                                        |
| `config.local.yaml` | Your personal overrides. Gitignored.                                                                                                                                                                                        |
| `prompts/<role>.md` | Your own prompt for a step, in place of drain's.                                                                                                                                                                            |
| `Dockerfile`        | [Your sandbox image](#your-sandbox-image), which extends drain's `node` or `jvm` base image.                                                                                                                                |
| `runs/<drain>/`     | One folder per drain: its [ledger](#the-ledger), its [drain summary](#the-drain-summary), each agent call's transcript, each setup's and check run's output, and a patch of anything an agent left uncommitted. Gitignored. |
| `runs/story-runs/`  | Each story run's state, saved after every step so that the next drain can resume it, in `<feature>/<story>/<n>.json`. Gitignored.                                                                                           |

drain works on a repo in any language. Your config names the checks and the setup command, and your image supplies the toolchain. Agents follow your repo's own Claude configuration (`CLAUDE.md` and `.claude/`), and drain brings no coding principles of its own.

Stories come from a tracker:

- **Local stories** are Markdown files with frontmatter in `docs/features/<slug>/`.
- **GitHub**: a feature is a parent issue, its stories are sub-issues, and blocked-by links are its dependencies.

drain keeps the tracker up to date. A story shows as in progress while it runs, then as drained or as needing a human, with a note that says why. drain moves a story only from the status it expects, so a change you make to a story during a drain wins: drain skips that story, or leaves its status as you set it.

### Local stories

A feature is a folder in `docs/features/`, named for the feature's slug: lower-case letters, digits and hyphens. Run drain from your repo's root, where it looks for that folder.

```text
docs/features/accounting/
├── feature.md
├── 01-ledger.md
└── 02-report.md
```

`feature.md` holds the feature's title in its frontmatter, and its description in its body:

```markdown
---
title: Accounting
---

drain keeps count of the time and tokens a drain uses.
```

Each story is a file named for its number and its id, such as `02-report.md`. The number sets the reading order, and the id is the slug after it. A story's frontmatter holds three keys, and no others:

| Key            | What it holds                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------- |
| `title`        | The story's title.                                                                                |
| `status`       | `draft`, `ready`, `in-progress`, `drained` or `needs-human`. A drain starts only `ready` stories. |
| `dependencies` | The ids of the stories in the same feature that must be drained first, or `[]` for none.          |

A story's body is its text. Its acceptance criteria are the top-level items of the list under its `## Acceptance criteria` heading, and the lines and items indented under an item belong to that criterion.

```markdown
---
title: Sum up a drain from its ledger
status: ready
dependencies: [ledger]
---

The report sums the ledger up per story and step.

## Acceptance criteria

- The report shows the time and tokens of each step.
- It compares drains:
  - by experiment label
  - by date
```

A drain takes the ready stories in drain order: each story after its dependencies, with ties broken by number. Before it starts, drain checks the whole feature. It stops, naming each file and the reason, when:

- a Markdown file in the folder isn't `feature.md` or named like a story
- a frontmatter is missing or invalid, or a key or a status is unknown
- two stories share an id or a number
- a dependency names no story in the feature, or the dependencies form a cycle
- a story has no acceptance criteria

drain writes each story's status in its file, in your working tree, and commits nothing. When a story run starts, the story's `status` becomes `in-progress`. When the run ends, it becomes `drained` or `needs-human`, and drain adds a dated drain note under a `## Drain notes` heading, which it adds at the end of the file if there isn't one:

```markdown
## Drain notes

- 2026-12-14 18:22 UTC: Needs a human: the implementer asks: Which currency should totals use? (see story/accounting/report)
```

drain changes nothing else in the file, and leaves the `## Drain notes` section out of the story's text, so no agent reads it.

A drain skips a ready story while a story it depends on, directly or not, isn't drained. It says why, leaves the skipped story as it was, and carries on with the rest. Once you've dealt with a story that needed a human, set it back to `ready`. The next drain starts it on a fresh story branch, and keeps the earlier one as `story/<feature>/<id>-attempt-<n>`.

drain's own [walking skeleton](docs/features/walking-skeleton/) is written this way.

### Checks

A story is green only when your repo's own checks pass. Name them in `.sandcastle-drain/config.yaml`, in two check tiers, beside the setup command that prepares a fresh copy of your code:

```yaml
setup: npm ci
checks:
  fast:
    - name: lint
      run: npm run lint
  full:
    - name: types
      run: npm run typecheck
    - name: tests
      run: npm test
```

- `setup` runs once per story, in the sandbox, before the implementer. If it fails, the story needs a human. Leave it out if your repo needs none.
- The implementer runs the `fast` checks while it works. You can leave them out.
- The `full` checks decide whether a story is green. drain runs every one of them, in order, after the implementer and after each of the fixer's runs. You need at least one.
- A check's `name` is letters, digits, `.`, `_` and `-`, starting with a letter or digit, and unique in its tier. Its `run` is a shell command, which passes when it exits 0.
- Checks that need Docker or outside services belong in your pull-request CI, since the sandbox has neither.

### Your sandbox image

Setup, checks and agents run in your repo's sandbox image, which holds what your repo builds with. drain ships two base images, and builds them on your machine the first time a drain needs them:

| Image  | What it holds                                                                                                                                                                                               |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node` | Debian trixie, with Node 26, npm, Corepack (for pnpm and yarn), git, curl and Claude Code, for the user `agent`. It has no gh and no credentials: pushes, pull requests and tracker calls stay on the host. |
| `jvm`  | Everything in `node`, plus Temurin JDKs 17, 21 and 25 in `/opt/java/<version>`. JDK 17 is `JAVA_HOME` and comes first on `PATH`, and `LANG` is `C.UTF-8`.                                                   |

Without a `.sandcastle-drain/Dockerfile`, your repo's sandbox image is `node`. To add to one, write a Dockerfile whose last stage starts `FROM sandcastle-drain-node` or `FROM sandcastle-drain-jvm`. Install system packages as `root`, then go back to `agent`. Copy a JDK into `/opt/java/<version>`, where Gradle looks for the toolchain your build asks for:

```dockerfile
FROM eclipse-temurin:11-jdk AS jdk11

FROM sandcastle-drain-jvm
COPY --from=jdk11 /opt/java/openjdk /opt/java/11

USER root
RUN apt-get update \
  && apt-get install -y --no-install-recommends jq \
  && rm -rf /var/lib/apt/lists/*
USER agent
```

- drain refuses a Dockerfile whose last stage starts from anything else, a stage of your own built on the base included.
- Before it builds your image, drain points `sandcastle-drain-node:latest` or `sandcastle-drain-jvm:latest` at the base this version of drain ships, so your `FROM` line gets it.
- Each image is tagged for a hash of what it's built from, such as `sandcastle-drain-node:1a2b3c4d5e6f`, and drain builds it only when that tag is missing. Your repo's image is `sandcastle-drain-repo-<folder>-<hash>`, and drain rebuilds it when your Dockerfile changes or the base does, as with a new version of drain.
- drain doesn't look at the files your Dockerfile copies. After you change one, change the Dockerfile too, say in a comment.
- drain builds your image with `.sandcastle-drain/` as its context. That folder also holds `runs/`, which grows with every drain, so copy the files you name, never the whole folder.
- npm's cache, Corepack's downloads, pnpm's store and Gradle's user home are on your repo's own cache volume, so they stay warm from story to story and from drain to drain. pnpm's store is there from pnpm 11. pnpm 10 and older keep theirs in drain's container, which lasts one drain.

### Lenses

After a story's checks pass, its lenses review its changes. Name them in `.sandcastle-drain/config.yaml`, beside the globs of your repo's UI files:

```yaml
lenses: [completeness, conventions, security, ui-ux]
ui:
  - src/components/**
  - "**/*.css"
```

- `lenses` lists the lenses that review each story, each once, in the order drain reports them. Leave it out to use all four: `completeness`, `conventions`, `security` and `ui-ux`.
- `ui` lists the globs of your repo's UI files. The `ui-ux` lens reviews only a story that changed a file one of them matches, so without `ui` it reviews none.
- A glob matches a file's whole path from the repo's root. `*` matches within one folder's or file's name, `**/` any folders, `?` one character, and `{a,b}` either choice. So `*.css` matches only at the root, and `**/*.css` in any folder. drain refuses any other glob, such as one with `[`, `\`, a leading `!` or `/`, or nested braces.
- Quote a glob that starts with `*`, which YAML would read as an alias.

### Step settings

Every agent call runs with its step's settings. The steps are `implementer`, `fixer` and `polisher`, and each lens by its name: `completeness`, `conventions`, `security` and `ui-ux`. Set what you want to change in `.sandcastle-drain/config.yaml`, under `steps`:

```yaml
steps:
  implementer:
    maxTurns: 150
    compactAt: 300000
  security:
    effort: xhigh
```

| Key            | What it sets                                                                                            | Default                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `model`        | The model, as Claude Code's `--model` names it.                                                         | `claude-opus-5-5`                                              |
| `effort`       | How hard the model thinks: `low`, `medium`, `high`, `xhigh` or `max`.                                   | `xhigh` for the implementer, `max` for `security`, else `high` |
| `maxTurns`     | The most turns an agent call takes.                                                                     | No limit                                                       |
| `maxBudgetUsd` | The most an agent call spends, in US dollars at list prices, even on a subscription.                    | No limit                                                       |
| `compactAt`    | The context, in tokens, at which Claude Code compacts. At least 100000, since Claude Code ignores less. | `200000`                                                       |

A setting you leave out keeps its default. The limits apply to each agent call, result retries and limit retries included. An agent call that reaches one ends early, and its story needs a human. Before each compaction, drain asks Claude Code to keep the story's acceptance criteria, with the status of each, the slices still to do and the decisions made so far.

Before a drain starts, drain checks the file. It stops on every problem at once, naming each key, such as `steps.implementer has an unknown key "efort"`. Without the file, drain refuses to start, since only your repo can name its full checks.

### The ledger

Each drain has an id, the UTC time it started, such as `2026-12-14T103205Z`, and a folder in `.sandcastle-drain/runs/`. Its ledger, `ledger.jsonl`, gets one line for every agent call, result retries, limit retries and failed calls included, and one for every check run. Here is an agent call's line, spread over several lines:

```json
{
  "kind": "agent-call",
  "drain": "2026-12-14T103205Z",
  "feature": "accounting",
  "story": "ledger",
  "step": "implementer",
  "model": "claude-opus-5-5",
  "effort": "xhigh",
  "label": "",
  "startedAt": "2026-12-14T10:32:07.412Z",
  "durationMs": 251873,
  "tokens": {
    "input": 1204,
    "output": 18311,
    "cacheRead": 402118,
    "cacheWrite": 61870
  },
  "costUsd": 2.5,
  "costBasis": "list",
  "turns": 9,
  "compactions": 0,
  "outcome": "returned",
  "terminalReason": "completed",
  "transcript": "ledger/1-implementer.transcript.jsonl",
  "leftovers": "ledger/1-implementer.uncommitted.patch"
}
```

- `tokens` and `costUsd` add up every model the agent call used, subagents and compaction included. The cost is an estimate at list prices, even on a subscription.
- `outcome` is what drain made of the agent call: `returned`, `no-result`, `failed`, `ended-early` or `out-of-step`. `terminalReason` is the reason Claude Code gave for stopping.
- A figure drain couldn't read, such as the tokens of an agent call that was cut off, is `null`.
- `transcript` is the path, in the drain's folder, of the agent call's raw stream.
- `leftovers` is the path, in the drain's folder, of a patch of what the agent call left behind, or `null` if it left nothing: the files the implementer, the fixer or the polisher didn't commit, or all that a lens changed in its lens copy.
- `label` is the drain's experiment label, from `drain run --label <name>`, which `drain report` compares drains by.

A check run's line, spread out the same way:

```json
{
  "kind": "check-run",
  "drain": "2026-12-14T103205Z",
  "feature": "accounting",
  "story": "ledger",
  "check": "tests",
  "tier": "full",
  "label": "",
  "startedAt": "2026-12-14T10:36:19.020Z",
  "durationMs": 48211,
  "outcome": "failed",
  "exitCode": 1,
  "fingerprint": ["1 failed in <time>", "FAIL ledger.test.ts"],
  "output": "ledger/3-full-tests.log"
}
```

- `outcome` is `passed` or `failed`, and `exitCode` is the check's, `0` once it passed.
- `fingerprint` is the lines of a failed check's output that report a failure, with times and temp paths masked, which the fix loop compares from round to round. A check that passed has none.
- `output` is the path, in the drain's folder, of the check's output, its stdout and stderr together. A setup's output is `<story>/setup.log`.

While a drain runs, each agent call prints a line such as `ledger: implementer's agent call: 4 min 11 s, 483,503 tokens, ~$2.50`, and each check run a line such as `ledger: full check tests failed (exit 1), 48.2 s`. A ledger line that can't be written is reported, and the drain carries on.

### The drain summary

A drain that runs to its end writes `summary.md` beside its ledger, and its last line names it: `Drain summary: .sandcastle-drain/runs/2026-12-14T103205Z/summary.md`. In `branch` mode, it's how you learn what landed and what's left for you:

- what became of each ready story, drained, needing a human and why, or skipped and why, and of the feature review
- each finding left for a person: the ones triage deferred, and the ones the polisher declined, with its reason, each with its file, lines and evidence
- the time and tokens of each story and step, and of the whole drain, with a link to each agent call's transcript

Times add up each agent call and check run, so a story whose lenses ran in parallel shows more time than it took. A drain that stops before its end writes no summary.

## Requirements

- Windows, macOS or Linux, with Node 24.2 or later
- git 2.38 or later
- Docker, through Docker Desktop, Colima or Rancher Desktop
- A Claude subscription, and a token from `claude setup-token` in the `CLAUDE_CODE_OAUTH_TOKEN` environment variable

## Design

[docs/adr/](docs/adr/) records the rewrite's decisions and why they were made, and [GLOSSARY.md](GLOSSARY.md) defines the words drain uses. [docs/rewrite-plan.md](docs/rewrite-plan.md) shows how far the rewrite has got.

## Development

```sh
npm ci
npm run check        # type check, lint, format check, boundary check and tests
npm run test:docker  # the tests that need Docker
npm run build        # compiles to dist/
```

`node src/main.ts` runs drain from source, without a build. The code is built test-first, in the layers that [ADR 0002](docs/adr/0002-onion-layers-and-composition-root.md) lays out and the folders of [ADR 0010](docs/adr/0010-concept-folders-grouped-by-glossary-section.md). [CLAUDE.md](CLAUDE.md) and [.claude/rules/](.claude/rules/) hold the conventions, for people and agents alike.

## License

MIT. See [LICENSE](LICENSE).
