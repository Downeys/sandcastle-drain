/**
 * What the `PreCompact` hook tells Claude Code to keep in its summary
 * (ADR 0007). It holds no `/`, which MSYS on Windows rewrites in the
 * arguments it passes to node.exe, as it does to the stub `claude`'s, and no
 * `'`, which each layer of quoting between drain and the hook would escape.
 */
export const COMPACT_INSTRUCTIONS = [
  "Write the summary for an agent that will carry on with this same task. Keep, word for word:",
  "- the acceptance-criteria checklist, with the status of each criterion",
  "- the slices still to do",
  "- the decisions made so far",
].join("\n");
