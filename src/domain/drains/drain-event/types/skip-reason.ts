import type { StoryStatus } from "../../../work/story/types/story-status.ts";
import type { StoryHeading } from "../../../work/story/types/story-heading.ts";

/** Why a drain skipped a ready story (GLOSSARY.md), leaving its status alone. */
export type SkipReason =
  | {
      /** Stories it depends on, directly or not, aren't drained. */
      readonly kind: "waiting";
      /** Those stories, in number order, with their statuses as they stood. */
      readonly on: readonly {
        readonly story: StoryHeading;
        readonly status: StoryStatus;
      }[];
    }
  /** Its status isn't ready any more, such as after a person changed it. */
  | { readonly kind: "status-changed"; readonly status: StoryStatus }
  /** The tracker can't write its status, and says why. */
  | { readonly kind: "status-unwritable"; readonly reason: string };
