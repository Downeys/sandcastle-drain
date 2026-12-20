import type { Check } from "../../../../domain/checks/check/check.ts";
import type { Story } from "../../../../domain/work/story/story.ts";

/** What the implementer is told about its story (ADR 0004). */
export type ImplementerInput = {
  readonly feature: { readonly title: string; readonly description: string };
  readonly story: Story;
  /**
   * The stories drained in the feature so far, in this drain or earlier ones,
   * oldest first.
   */
  readonly drainedStories: readonly {
    readonly title: string;
    readonly summary: string;
  }[];
  /** The target repo's fast checks, to run while it works, in order. */
  readonly fastChecks: readonly Check[];
};
