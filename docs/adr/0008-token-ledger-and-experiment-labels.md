---
status: accepted
---

# A token ledger, compared by experiment labels

To choose a model and effort for each step, you need each step's time and tokens. sandcastle's `iterations[].usage` can't supply them: it holds only the last assistant message's usage, not the call's total, and on drain's isolated provider it stays empty.

## Decision

- **The ledger.** Each drain has an id, the UTC time it started, such as `2026-12-14T103205Z`, and a folder, `.sandcastle-drain/runs/<drain>/`. Its ledger is `ledger.jsonl` in that folder, in JSON Lines, with one line per agent call and one per check run.
  - **An agent call line records:** drain, feature, story, step, model, effort, experiment label, start time, duration, tokens (input, output, cache reads and cache writes), cost estimate, turns, compactions, outcome, transcript and leftovers.
    - Its keys, in this order: `kind` (`"agent-call"`), `drain`, `feature`, `story`, `step`, `model`, `effort`, `label`, `startedAt`, `durationMs`, `tokens` (`input`, `output`, `cacheRead`, `cacheWrite`), `costUsd`, `costBasis`, `turns`, `compactions`, `outcome`, `terminalReason`, `transcript` and `leftovers`.
    - Every key is always there. A figure drain couldn't read, such as the tokens of an agent call that printed no `result` event, is `null`. So `jq` and `drain report` never have to tell a missing key from a missing figure.
    - `outcome` is what drain made of the agent call: `returned`, `no-result`, `failed`, `ended-early`, `rate-limited` or `out-of-step`. `terminalReason` keeps Claude Code's own `terminal_reason`, such as `completed` or `max_turns`, or `null`.
    - A retry of a structured result is an agent call of its own ([ADR 0004](0004-story-pipeline-and-loop-limits.md)), with its own line. So is a limit retry, and an agent call that failed. The wait before a limit retry is no agent call, and has no line.
    - `story` is the story's id, or `null` for the feature review's agent calls ([ADR 0004](0004-story-pipeline-and-loop-limits.md)), as it is on their check runs' lines.
  - **A check run line records:** drain, feature, story, check, tier, experiment label, start time, duration, outcome, exit code, failure fingerprint and the check's log.
    - Its keys, in this order: `kind` (`"check-run"`), `drain`, `feature`, `story`, `check`, `tier` (`fast` or `full`), `label`, `startedAt`, `durationMs`, `outcome` (`passed` or `failed`), `exitCode`, `fingerprint` and `output`.
    - `fingerprint` holds the check's own failure lines, as the failure fingerprint does ([ADR 0004](0004-story-pipeline-and-loop-limits.md)), or `null` once the check passes.
    - `output` is the check run's log, `<story>/<n>-<tier>-<check>.log` in the drain's folder, which holds the check's stdout and stderr, merged. Setup's log is `<story>/setup.log`. Setup is no check run and has no line.
- **Transcripts.** drain keeps each agent call's raw stream, line for line, and writes it once the call ends, to `<story>/<n>-<step>.transcript.jsonl` in the drain's folder. `<n>` numbers a sandbox's agent calls and check runs in one sequence, so the story's folder reads in the order they ran. The patch of anything the agent left uncommitted goes beside it ([ADR 0003](0003-isolated-docker-sandbox-and-host-credentials.md)).
  - The line's `transcript` is that path, relative to the drain's folder and with `/` on every host, so the drain summary beside the ledger can link it.
  - The line's `leftovers` is the path, written the same way, of the patch of what the agent call left behind, or `null` if it left nothing. For the implementer, the fixer and the polisher it's `<story>/<n>-<step>.uncommitted.patch`. For a lens, whose commits and files never reach the story, it's `<story>/<n>-<lens>.leftovers.patch`. The patch of the run that brings a failed call's commits back belongs to no agent call, so it stays out of the key.
  - The feature review's logs, transcripts and patches go in `_feature-review/` in the drain's folder, in place of `<story>/`. That is its sandbox's id, and no story's id can start with `_`.
  - A transcript that can't be written stops the drain, as a patch that can't be written does.
- **Writing the ledger.** After each agent call, the use case emits an `agent-call-ended` domain event with the step's settings and the call's figures, and after each check run a `check-run-ended` event with the run. A subscriber turns each into a ledger line.
  - The pipeline never waits on a write. The ledger keeps its lines in the order they came, and the use case waits for the writes still pending only when the drain ends, however it ends.
  - A write that fails emits `ledger-not-written`, which the CLI reports, and the drain carries on.
  - After each agent call, the CLI prints its time, its tokens of every kind added up, and its cost estimate: `ledger: implementer's agent call: 4 min 11 s, 483,503 tokens, ~$2.50`.
- **Token totals** come from the `result` event that Claude Code emits at the end of each agent call. drain reads it through its own wrapper of the agent's `parseStreamLine`, which sandcastle calls on every line of the stream. sandcastle's `logging.onAgentStreamEvent` fires only with file logging, which prints two lines to stdout on every agent call. Spike 4 found which of its fields to use:
  - Tokens and the cost estimate come from `model_usage_since_last_result`. It holds each model's tokens and cost for this agent call alone, compaction included. drain adds up every model in it, subagents' models included, and keeps no breakdown per model.
  - Claude Code doesn't document that field. If it's missing, drain subtracts the session's previous `modelUsage` from this one, model by model. A model new to the session counts from zero.
  - drain reads each figure on its own. A figure that's missing or of the wrong type is `null` in the ledger, and the agent call keeps its outcome.
  - Not `usage`: it counts the main loop only. In one Opus agent call, two compactions added 84,000 input and 200,000 cache-read tokens that it didn't show.
  - Not `modelUsage` or `total_cost_usd`: they add up every agent call in a resumed session, so the fixer's later rounds and every retry would count the earlier calls again.
  - The cost is an estimate at list prices (`costBasis: "list"`), even on a subscription.
  - The turns come from `num_turns`, and the compactions from the stream's `compact_boundary` events ([ADR 0007](0007-compact-early-instead-of-splitting.md)). The outcome of an agent call that ended early comes from `is_error` and `terminal_reason` ([ADR 0004](0004-story-pipeline-and-loop-limits.md)).
  - The stream's assistant events carry snapshots taken partway through each message, so adding them up undercounts.
- **Effort.** The ledger records the effort drain passed. Claude Code lowers an effort a model doesn't support without saying so, and the `result` event doesn't report effort. Hooks see the effort that took effect, as `effort.level`. Spike 4 saw no lowering of `xhigh` or `max` on Claude Opus 5.5 or Claude Haiku 5.5.
- **The drain summary.** A drain that runs to its end writes its drain summary, `summary.md`, beside the ledger, once the ledger's writes have all ended. Its last lines name the feature branch and the summary's path.
  - In order, it gives what became of each story the drain considered and of the feature review, then the deferred and declined findings left for a person ([ADR 0005](0005-finding-categories-and-triage.md)), then the time and tokens of each story and step, and of the whole drain.
  - Times are sums. A step's time adds up its agent calls' or its check runs' times, and a story's adds up its steps'. A story's lenses run in parallel, so its time is more than the time it took.
  - It links each agent call's transcript rather than copying it.
  - A summary that can't be written stops the drain, where a ledger line that can't be written is only reported. A drain that stops partway, or ends before any story, writes none.
  - Pruning old transcripts comes in stage 4.
- **Experiment labels.** `run --label <name>` tags a drain's ledger lines. A drain without one has `label: ""`. `report --label <name> --since <date>` compares drains by label, for example one effort setting against another.

## Considered options

- **An A/B harness that drains the same story twice:** deferred, because it doubles the cost of every comparison. Labels compare real drains first.
