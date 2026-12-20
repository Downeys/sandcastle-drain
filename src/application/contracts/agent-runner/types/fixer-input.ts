import type { Check } from "../../../../domain/checks/check/check.ts";
import type { CheckRun } from "../../../../domain/checks/check-run/check-run.ts";
import type { StoryOrFeature } from "./story-or-feature.ts";

/**
 * What the fixer is told in its first agent call of a fix loop, for a story
 * or the feature review (ADR 0004).
 */
export type FixerInput = StoryOrFeature & {
  /** The target repo's full checks, in the order drain runs them. */
  readonly fullChecks: readonly Check[];
  /** The latest round's full check runs that failed, in order. */
  readonly failing: readonly CheckRun[];
};
