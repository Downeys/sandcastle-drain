import type { Story } from "../../domain/work/story/story.ts";
import type { StoryStatus } from "../../domain/work/story/types/story-status.ts";

/** The accounting feature's story with this number and id, titled for its id. */
export function story(
  number: number,
  id: string,
  status: StoryStatus,
  dependencies: readonly string[] = [],
): Story {
  return {
    id,
    number,
    title: `Story ${id}`,
    status,
    dependencies,
    text: `## Acceptance criteria\n\n- ${id} works`,
    acceptanceCriteria: [`${id} works`],
    source: `accounting/${String(number).padStart(2, "0")}-${id}.md`,
  };
}
