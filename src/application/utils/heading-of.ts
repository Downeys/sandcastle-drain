import { storyHeadingOf } from "../../domain/work/story/story-heading-of.ts";
import type { StoryHeading } from "../../domain/work/story/types/story-heading.ts";
import type { StoryOrFeature } from "../contracts/agent-runner/types/story-or-feature.ts";

/**
 * Whose a step's events are: the heading of the story the agents work on,
 * or `null` for the feature review's.
 */
export function headingOf(work: StoryOrFeature): StoryHeading | null {
  return "story" in work ? storyHeadingOf(work.story) : null;
}
