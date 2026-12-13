---
status: accepted
---

# Compact early instead of splitting big stories

drain 0.5.0 asked the implementer to split big issues before working on them. But size guessed before the work starts is a poor signal, and current models handle much larger stories. What actually hurts on a big story is a long context. Quality drops well before Claude Code compacts on its own, because by default it waits until the context holds several hundred thousand tokens.

## Decision

- drain never splits a story by size. Instead, each step has a `compactAt` setting. The implementer's default is 200,000 tokens, and so is every other step's.
  - drain passes it on every agent call, as Claude Code's `autoCompactWindow` setting in sandcastle's `config`, beside the hook below.
  - Claude Code ignores a window under 100,000 tokens, so drain's config refuses one.
  - Claude Code compacts 33,000 tokens below the window: it keeps 20,000 for writing the summary, and a buffer of 13,000. So the implementer compacts at about 167,000 tokens.
- A `PreCompact` hook, passed through sandcastle's `config`, tells the summary to keep:
  - the acceptance-criteria checklist, with each criterion's status
  - the slices still to do
  - the decisions made so far
- The implementer commits after every green slice, so compaction never loses work.
- The ledger counts compactions per agent call, from the `compact_boundary` events in Claude's stream, and `report` flags any story that compacted more than twice.
- The implementer can still stop when a story is ambiguous or is really several features. It returns `split-proposed` with the stories it suggests. The story then needs a human, and drain creates nothing.

## What spike 4 found

- **The window applies per agent call.** The `autoCompactWindow` setting and the `CLAUDE_CODE_AUTO_COMPACT_WINDOW` variable, set after drain's marker, both moved the point where Claude Code compacted. The next agent call in the same story, with neither, didn't compact at 100,000 tokens.
- **Without a window, Claude Code picks one, and it changes.** It picked 400,000 tokens for Claude Haiku 5.5. For Claude Opus 5.5 it picked 400,000 on the first agent call in a fresh Claude folder, then 1,000,000 on every later call. Each story starts with a fresh folder, so drain passes a window on every agent call.
- **The hook steers the summary.** Claude Code ran it before each of 15 compactions, and its output became the summary's instructions. Every summary began with a line the hook asked for and kept the facts it named. Every run that finished got those facts right.
- **A large tool output brings compaction forward.** With a 100,000-token window, compaction came at about 61,000 tokens straight after a 20,000-token file read, instead of at 67,000. Claude Code's check seems to count output added since the last model call at about a third more than its real size.
- **Too small a window ends the agent call.** When the context refills to the threshold within 3 turns of a compaction, 3 times in a row, Claude Code ends the call: "Autocompact is thrashing". A 100,000-token window thrashed on file reads of about 20,000 tokens each. At 200,000, Opus read 40,000 tokens per message without thrashing.
- **How a compaction shows in the stream**, in order:
  1. a `system` event with `"status": "compacting"`
  2. the `SessionStart` hook's events, as `SessionStart:compact`. The `PreCompact` and `PostCompact` hooks show no events.
  3. a `system` event with `"compact_result": "success"`
  4. a `compact_boundary` event, whose `compact_metadata` gives `trigger`, `pre_tokens`, `post_tokens` and `duration_ms`
  5. a `user` message holding the summary

  A compaction took 6 to 13 seconds. Its tokens count in the `result` event's `modelUsage`, but not in its `usage` ([ADR 0008](0008-token-ledger-and-experiment-labels.md)).

## Considered options

- **The `CLAUDE_CODE_AUTO_COMPACT_WINDOW` variable,** set by drain's wrapper after the marker: it works as well. The setting keeps an agent call's Claude Code settings in one `config`, beside the hook.
