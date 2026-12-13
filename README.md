# sandcastle-drain

drain is a CLI that turns a feature's stories into reviewed, tested commits on a feature branch. Its Claude Code agents work in a Docker sandbox built on [`@ai-hero/sandcastle`](https://github.com/mattpocock/sandcastle).

> [!IMPORTANT]
> **drain 0.6.0 is being rewritten from scratch, and no command works yet.** This README describes the design that the rewrite is building. The version on npm is 0.5.0, which drains GitHub issues labelled `sandcastle` into one pull request each. Its code and README are at tag [`v0.5.0`](https://github.com/Downeys/sandcastle-drain/tree/v0.5.0).

## How it works

You describe a feature as stories, each with its acceptance criteria. `drain run <feature>` drains the feature's ready stories one at a time, in dependency order. Each story goes through these steps:

1. **Implement.** The implementer builds the story test-first and commits after every green slice.
2. **Fix loop.** Your repo's checks run. While they fail, the fixer fixes, until the checks pass, the same failure repeats, or the fixer has tried five times.
3. **Review.** Lenses review the story's changes in parallel: completeness against the acceptance criteria, conventions, security, and UI/UX when UI files changed. Triage routes each finding by its category, in code: to the polisher, to a person, or nowhere.
4. **Polish.** The polisher fixes each finding routed to it, or declines it with a reason, and the checks run again. Up to two re-reviews follow, each covering only what changed.
5. **Drain.** The story lands on the feature branch as one commit.

A story that needs a person's decision stops there. drain skips the stories that depend on it and carries on with the rest. After the last story, a feature review looks over the whole feature once.

The delivery mode decides how the feature reaches people:

- `branch` leaves the feature branch in your local repo and pushes nothing.
- `pr`, the default, opens a draft pull request after the first drained story, and marks it ready after the feature review. drain never merges it.
- `merge`, for personal repos, does the same and then merges the pull request.

By default every step runs Claude Opus 5.5 at `high` effort or more, so a drain uses a lot of your subscription. You can change each step's model, effort and limits. When your subscription's limit is reached, drain waits for the reset. An interrupted drain resumes at the last step that finished.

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

| Path                | What it holds                                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `config.yaml`       | Your checks and setup command, the delivery mode, and each step's model, effort and limits. A published JSON Schema validates it. |
| `config.local.yaml` | Your personal overrides. Gitignored.                                                                                              |
| `prompts/<role>.md` | Your own prompt for a step, in place of drain's.                                                                                  |
| `Dockerfile`        | Your sandbox image, which extends drain's `node` or `jvm` base image.                                                             |
| `runs/`             | The ledger: the time and tokens of every agent call and check run. Gitignored.                                                    |

drain works on a repo in any language. Your config names the checks and the setup command, and your image supplies the toolchain. Agents follow your repo's own Claude configuration (`CLAUDE.md` and `.claude/`), and drain brings no coding principles of its own.

Stories come from a tracker:

- **Local stories** are Markdown files with frontmatter in `docs/features/<slug>/`.
- **GitHub**: a feature is a parent issue, its stories are sub-issues, and blocked-by links are its dependencies.

drain keeps the tracker up to date. A story shows as in progress while it runs, then as drained or as needing a human, with a comment that says why.

## Requirements

- Windows, macOS or Linux, with Node 24 or later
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

`node src/main.ts` runs drain from source, without a build. The code is built test-first, in the layers that [ADR 0002](docs/adr/0002-onion-layers-and-composition-root.md) lays out. [CLAUDE.md](CLAUDE.md) and [.claude/rules/](.claude/rules/) hold the conventions, for people and agents alike.

## License

MIT. See [LICENSE](LICENSE).
