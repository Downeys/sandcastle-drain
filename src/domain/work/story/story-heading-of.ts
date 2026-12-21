import type { Story } from "./story.ts";
import type { StoryHeading } from "./types/story-heading.ts";

/** A story as drain's events name it: by its id and title alone. */
export function storyHeadingOf({
  id,
  title,
}: Pick<Story, "id" | "title">): StoryHeading {
  return { id, title };
}
