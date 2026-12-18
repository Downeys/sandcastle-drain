import type { Check } from "../../../../domain/check/check.ts";
import type { CheckRun } from "../../../../domain/check-run/check-run.ts";
import type { Story } from "../../../../domain/story/story.ts";

/** What the fixer is told in its first agent call of a fix loop (ADR 0004). */
export type FixerInput = {
  /** The story whose work is on the story branch. */
  readonly story: Story;
  /** The target repo's full checks, in the order drain runs them. */
  readonly fullChecks: readonly Check[];
  /** The latest round's full check runs that failed, in order. */
  readonly failing: readonly CheckRun[];
};
