import type { StoryStatus } from "../../../../domain/work/story/types/story-status.ts";

/** What came of moving a story's status. */
export type StatusWrite =
  | { readonly kind: "written" }
  /**
   * The story's status wasn't the one the move starts from, such as after a
   * person changed it, so nothing was written.
   */
  | { readonly kind: "changed"; readonly status: StoryStatus }
  /** The tracker can't write the story's status, and says why. */
  | { readonly kind: "unwritable"; readonly reason: string };
