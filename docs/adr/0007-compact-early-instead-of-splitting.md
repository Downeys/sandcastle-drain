---
status: proposed
---

# Compact early instead of splitting big stories

drain 0.5.0 asked the implementer to split big issues before working on them. But size guessed before the work starts is a poor signal, and current models handle much larger stories. What actually hurts on a big story is a long context. Quality drops well before Claude Code compacts on its own, because by default it waits until the context window is nearly full.

## Decision

- drain never splits a story by size. Instead, each step has a `compactAt` setting, passed to Claude Code as `CLAUDE_CODE_AUTO_COMPACT_WINDOW` (minimum 100,000 tokens). The implementer's default is 200,000.
- A `PreCompact` hook, passed through sandcastle's settings, tells the summary to keep:
  - the acceptance-criteria checklist, with each criterion's status
  - the slices still to do
  - the decisions made so far
- The implementer commits after every green slice, so compaction never loses work.
- The ledger counts compactions per agent call, and `report` flags any story that compacted more than twice.
- The implementer can still stop when a story is ambiguous or is really several features. It returns `split-proposed` with the stories it suggests. The story then needs a human, and drain creates nothing.

## Open until the spikes pass

Spike 4 in [the rewrite plan](../rewrite-plan.md) confirms:
- that `CLAUDE_CODE_AUTO_COMPACT_WINDOW` applies per agent call
- that the `PreCompact` hook reaches Claude Code through sandcastle's `config`
- how a compaction shows up in the stream
