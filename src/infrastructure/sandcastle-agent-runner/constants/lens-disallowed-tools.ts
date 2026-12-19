/**
 * The flags that deny a lens Claude Code's editing tools (ADR 0005).
 * sandcastle's `claudeCode()` refuses `permissions` in its settings, so the
 * flag replaces the setting. Bash can still write, which the lens copy
 * contains.
 */
export const LENS_DISALLOWED_TOOLS = [
  "--disallowedTools",
  "Edit,Write,NotebookEdit",
] as const;
