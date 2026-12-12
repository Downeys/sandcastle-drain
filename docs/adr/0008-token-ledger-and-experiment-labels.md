---
status: accepted
---

# A token ledger, compared by experiment labels

To choose a model and effort for each step, you need each step's time and tokens. sandcastle's `iterations[].usage` can't supply them: it holds only the last assistant message's usage, not the call's total.

## Decision

- **The ledger.** drain writes a ledger to `.sandcastle-drain/runs/` as JSON Lines, with one line per agent call and one per check run.
  - **An agent call line records:** drain, feature, story, step, model, effort, experiment label, start time, duration, tokens (input, output, cache reads and cache writes), cost estimate, turns, compactions and outcome.
  - **A check run line records:** check, tier, duration, result and failure fingerprint.
- **Token totals** come from the `result` event that Claude Code emits at the end of each call (`usage`, `modelUsage`, `total_cost_usd`, `num_turns`). drain reads it through sandcastle's `logging.onAgentStreamEvent`. Spike 4 in [the rewrite plan](../rewrite-plan.md) confirms these fields.
- **A summary per drain.** Each drain also writes a short Markdown summary beside the ledger, with time and tokens per story and step. It links to transcripts rather than copying them, and old transcripts are pruned.
- **Experiment labels.** `run --label <name>` tags a drain's ledger lines. `report --label <name> --since <date>` compares drains by label, for example one effort setting against another.

## Considered options

- **An A/B harness that drains the same story twice:** deferred, because it doubles the cost of every comparison. Labels compare real drains first.
