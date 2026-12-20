import type { Story } from "../../../domain/work/story/story.ts";
import type { FeatureRead } from "./types/feature-read.ts";
import type { StatusUpdate } from "./types/status-update.ts";
import type { StatusWrite } from "./types/status-write.ts";

/** Where a team keeps its features and stories (GLOSSARY.md). */
export type Tracker = {
  /** Reads a feature and its stories, which come back in number order. */
  readFeature(slug: string): Promise<FeatureRead>;
  /**
   * Moves a story, found by its source, from `from` to `to`, and adds the
   * update's drain note when it has one. Writes nothing unless the story's
   * status is still `from`, so a person's change wins.
   */
  updateStatus(story: Story, update: StatusUpdate): Promise<StatusWrite>;
};
