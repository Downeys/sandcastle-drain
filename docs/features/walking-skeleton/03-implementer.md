---
title: Run the implementer on each ready story in its own sandbox
status: drained
dependencies: [stub-claude, local-stories]
---

The first half of the tracer bullet. `drain run <feature>` gives each ready story a story branch and a sandbox, and runs the story's first step there: the implementer, through real sandcastle and the stub `claude`. drain reads the implementer's structured result and decides whether the story is drained or needs a human ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md)). Landing drained stories on the feature branch comes in story 04. The end-to-end test starts here, and every later story extends it.

## Acceptance criteria

- `drain run <feature>` creates the feature branch, `feature/<feature>`, from `main` if it doesn't exist.
- Each ready story, in drain order, gets a story run on its story branch, `story/<feature>/<story>`, cut from the tip of the feature branch. The story run works in a sandbox of its own, opened with sandcastle's `createSandbox`.
- A feature with no ready stories drains nothing and says so.
- The implementer's prompt holds the story with its acceptance criteria, the feature's description, and the summaries of the stories already drained in the feature. It asks the implementer to:
  - work test-first and commit after every green slice
  - write commit messages in the target repo's conventions, never start a subject with `[`, and never put a `---` line in a body ([ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md))
  - end with its result, in the shape below
- The prompt brings no coding principles of drain's own. The implementer follows the target repo's own Claude configuration ([ADR 0001](../../adr/0001-rewrite-as-a-cli-on-sandcastle.md)).
- drain reads the last `<implementer-result>` block in the agent call's output, unwraps a code fence around it, and checks it against the implementer's zod schema. The result holds:
  - an outcome: `done`, `needs-human` with a question, or `split-proposed` with the stories the implementer suggests
  - each acceptance criterion, with whether it is met and the evidence
  - a summary
  - optionally, a subject for the story's squash commit, in the target repo's conventions
- A story whose implementer is `done` with at least one commit is drained.
- A story needs a human, with the reason, when its implementer:
  - is `done` without a commit
  - returns `needs-human`
  - makes a split proposal, from which drain creates no stories
  - fails: its agent call exits non-zero or reports an error, or its result is missing or fails the schema
- A story that needs a human keeps its story branch, with the commits that reached the host. The drain carries on with the next story.
- drain adds `am.keepcr=true` to its own environment through `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_<n>` and `GIT_CONFIG_VALUE_<n>`, after any entries already there. It adds `.sandcastle/` to the target repo's `.git/info/exclude` ([ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md)).
- The command line shows each story and step as it starts and ends. It renders domain events that the pipeline emits without waiting on any subscriber ([ADR 0002](../../adr/0002-onion-layers-and-composition-root.md)).
- The composition root takes the sandbox provider, and the end-to-end test hands in the test provider. Without one, `drain run` says that drain's sandbox arrives in stage 3, and exits non-zero.
- The end-to-end test drains a feature with two independent stories in a scratch repo. For the first, the stub's implementer commits a file and returns `done`: the story is drained, and its story branch holds the commit. For the second, it returns `needs-human`, and that story needs a human.

## Seams under test

- **The end-to-end test**, from `drain run` through real sandcastle and host git with the stub: catches wiring, sync and git mistakes on all three systems; misses the rarer branches of each decision, which the seams below cover.
- **The use case that drains a feature**, with a fake for every contract: catches the pipeline's decisions, such as which outcomes leave a story drained, and that the drain carries on; misses the adapters.
- **The `AgentRunner` contract's suite**, run against its fake and against `SandcastleAgentRunner` with the stub: catches the result's parsing and the shape of the call's outcome, and keeps the fake honest; misses decisions above the contract.
- **Domain: from an implementer's result to the story's outcome**, as unit tests: catches cases such as `done` without a commit.

## Notes

- `Sandbox.run()` doesn't parse structured output, so drain parses `SandboxRunResult.stdout` itself. Spike 4's `parseTagged` and `ImplementerResult`, in `structured-output.ts` on the local `spike/agent-call-settings` branch, are a starting point.
- sandcastle's `logging.onAgentStreamEvent` fires only with file logging, which prints two lines to stdout on every run. Wrapping the agent provider's `parseStreamLine` sees every raw stream line without it. `AgentProvider` is a public interface.
- `createSandbox` throws if the story branch is checked out in another worktree, and it installs `SIGINT` and `SIGTERM` handlers.
- The prompts must ship in the npm package, whose `files` holds only `dist/`.
- A story that depends on one that needs a human isn't skipped until story 07.
