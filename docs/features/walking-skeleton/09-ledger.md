---
title: Record every agent call in the ledger
status: drained
dependencies: [step-settings]
---

To choose each step's model and effort, a person needs every agent call's time and tokens ([ADR 0008](../../adr/0008-token-ledger-and-experiment-labels.md)). This story writes the ledger as JSON Lines, from the `result` event Claude Code emits at the end of each agent call, through a subscriber to the pipeline's domain events. Check runs join the ledger in story 11.

## Acceptance criteria

- Each drain gets an id, and writes its ledger to `.sandcastle-drain/runs/<drain>/ledger.jsonl`.
- Each agent call, retries included, adds one line with the drain, feature, story, step, model, effort as passed, experiment label, start time, duration, tokens (input, output, cache reads and cache writes), cost estimate, turns, compactions and outcome.
- Tokens and the cost estimate come from the `result` event's `model_usage_since_last_result`. If that field is missing, drain subtracts the session's previous `modelUsage` from this one. They never come from `usage` or `total_cost_usd`. The cost is marked `costBasis: "list"`.
- Turns come from `num_turns`, and compactions are the number of `compact_boundary` events in the call's stream. The outcome of a call that ended early comes from `is_error` and `terminal_reason`.
- The experiment label is empty until `--label` arrives in stage 4.
- Each agent call's raw stream is saved as a transcript in the drain's folder, and the call's ledger line points to it.
- A subscriber to domain events writes the ledger, and the pipeline never waits on it. A write that fails is reported, and doesn't stop the drain.
- After the end-to-end test's drain, the ledger holds one line per agent call the stub answered, with the stub's token counts.

## Seams under test

- **The ledger contract's suite**, run against its fake and against the JSON Lines file: catches mistakes in the line format, and keeps the fake honest.
- **From a stream to a ledger line**, through the `AgentRunner` contract's suite with the stub: catches each field's source, the fallback and the compaction count included.
- **The use case**, with fakes: catches a retry or a failed agent call that gets no line.

## Notes

- `.sandcastle-drain/runs/` is already gitignored.
- Since story 05, each drain has its id and its folder. `main.ts` names the drain by the UTC time it started, such as `2026-12-14T103205Z`, and the folder holds each story run's logs, in a folder per story. drain also adds `.sandcastle-drain/runs/` to the target repo's info/exclude.
  - `RUNS_FOLDER` lives in the sandcastle agent runner's `constants/`. Move it up a level when the ledger needs it.
- Since story 08, `watchingResult`, in the sandcastle agent runner's `utils/`, wraps the agent's `parseStreamLine` and keeps each agent call's last `result` event, which tells an early end from a failure ([ADR 0008](../../adr/0008-token-ledger-and-experiment-labels.md)). The ledger extends it with the fields it needs, and counts the `compact_boundary` events the same way.
- Pruning old transcripts comes in stage 4.
