import type { Changes } from "../../../../domain/changes/changes.ts";
import type { CheckRun } from "../../../../domain/check-run/check-run.ts";
import type { Story } from "../../../../domain/story/story.ts";

/** What a lens is told about the story it reviews (ADR 0005). */
export type LensInput = {
  /** The story whose work is on the story branch. */
  readonly story: Story;
  /** The story branch's changes since it left the feature branch. */
  readonly changes: Changes;
  /** The latest round's full check runs, which all passed, in order. */
  readonly fullChecks: readonly CheckRun[];
};
