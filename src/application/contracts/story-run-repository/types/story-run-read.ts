import type { StoryRun } from "../../../../domain/drains/story-run/story-run.ts";

/**
 * A story's latest story run, as it was last saved, or none, or why it can't
 * be read, such as a file a person edited or an older drain wrote.
 */
export type StoryRunRead =
  | { readonly kind: "found"; readonly storyRun: StoryRun }
  | { readonly kind: "none" }
  | { readonly kind: "unreadable"; readonly reason: string };
