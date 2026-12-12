import type { Story } from "../../domain/story.js";

export interface StoryRunRepository {
  save(story: Story): Promise<void>;
}
