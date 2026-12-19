import type { StoryHeading } from "../../../domain/drain-event/types/story-heading.ts";
import type { StoryOrFeature } from "../../contracts/agent-runner/types/story-or-feature.ts";

/**
 * Whose a step's events are: the heading of the story the agents work on,
 * or `null` for the feature review's.
 */
export function headingOf(work: StoryOrFeature): StoryHeading | null {
  return "story" in work
    ? { id: work.story.id, title: work.story.title }
    : null;
}
