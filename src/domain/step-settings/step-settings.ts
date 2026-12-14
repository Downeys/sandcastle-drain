import type { Effort } from "./types/effort.ts";

/**
 * What every agent call of one step runs with (GLOSSARY.md, ADR 0004). The
 * limits apply to each agent call, its result retries included.
 */
export type StepSettings = {
  /** The model's name, such as `claude-opus-5-5`. */
  readonly model: string;
  readonly effort: Effort;
  /** The most turns an agent call takes, if there's a limit. */
  readonly maxTurns?: number;
  /** The most an agent call spends, in US dollars, if there's a limit. */
  readonly maxBudgetUsd?: number;
  /**
   * The compaction window, in tokens (ADR 0007), at least `MIN_COMPACT_AT`.
   * Claude Code compacts 33,000 tokens below it.
   */
  readonly compactAt: number;
};
