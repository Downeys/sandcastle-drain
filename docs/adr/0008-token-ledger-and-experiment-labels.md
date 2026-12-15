---
status: accepted
---

# A token ledger, compared by experiment labels

To choose a model and effort for each step, you need each step's time and tokens. sandcastle's `iterations[].usage` can't supply them: it holds only the last assistant message's usage, not the call's total, and on drain's isolated provider it stays empty.

## Decision

- **The ledger.** drain writes a ledger to `.sandcastle-drain/runs/` as JSON Lines, with one line per agent call and one per check run.
  - **An agent call line records:** drain, feature, story, step, model, effort, experiment label, start time, duration, tokens (input, output, cache reads and cache writes), cost estimate, turns, compactions and outcome.
    - A retry of a structured result is an agent call of its own ([ADR 0004](0004-story-pipeline-and-loop-limits.md)), with its own line.
  - **A check run line records:** check, tier, duration, result and failure fingerprint.
- **Token totals** come from the `result` event that Claude Code emits at the end of each agent call. drain reads it through its own wrapper of the agent's `parseStreamLine`, which sandcastle calls on every line of the stream. sandcastle's `logging.onAgentStreamEvent` fires only with file logging, which prints two lines to stdout on every agent call. Spike 4 found which of its fields to use:
  - Tokens and the cost estimate come from `model_usage_since_last_result`. It holds each model's tokens and cost for this agent call alone, compaction included.
  - Claude Code doesn't document that field. If it's missing, drain subtracts the session's previous `modelUsage` from this one.
  - Not `usage`: it counts the main loop only. In one Opus agent call, two compactions added 84,000 input and 200,000 cache-read tokens that it didn't show.
  - Not `modelUsage` or `total_cost_usd`: they add up every agent call in a resumed session, so the fixer's later rounds and every retry would count the earlier calls again.
  - The cost is an estimate at list prices (`costBasis: "list"`), even on a subscription.
  - The turns come from `num_turns`, and the compactions from the stream's `compact_boundary` events ([ADR 0007](0007-compact-early-instead-of-splitting.md)). The outcome of an agent call that ended early comes from `is_error` and `terminal_reason` ([ADR 0004](0004-story-pipeline-and-loop-limits.md)).
  - The stream's assistant events carry snapshots taken partway through each message, so adding them up undercounts.
- **Effort.** The ledger records the effort drain passed. Claude Code lowers an effort a model doesn't support without saying so, and the `result` event doesn't report effort. Hooks see the effort that took effect, as `effort.level`. Spike 4 saw no lowering of `xhigh` or `max` on Claude Opus 5.5 or Claude Haiku 5.5.
- **The drain summary.** Each drain also writes a drain summary, a short Markdown file beside the ledger, with time and tokens per story and step. It links to transcripts rather than copying them, and old transcripts are pruned.
- **Experiment labels.** `run --label <name>` tags a drain's ledger lines. `report --label <name> --since <date>` compares drains by label, for example one effort setting against another.

## Considered options

- **An A/B harness that drains the same story twice:** deferred, because it doubles the cost of every comparison. Labels compare real drains first.
