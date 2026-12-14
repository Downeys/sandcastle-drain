import type { Story } from "../../../../domain/story/story.ts";

/** What the implementer is told about its story (ADR 0004). */
export type ImplementerInput = {
  readonly feature: { readonly title: string; readonly description: string };
  readonly story: Story;
  /** The stories this drain has drained in the feature so far, in order. */
  readonly drainedStories: readonly {
    readonly title: string;
    readonly summary: string;
  }[];
};
