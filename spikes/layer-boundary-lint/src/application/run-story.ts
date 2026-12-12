import { Story } from "../domain/story.js";
import type { AgentRunner } from "./ports/agent-runner.js";
import type { StoryEvent } from "./story-events.js";

export async function runStory(
  story: Story,
  runner: AgentRunner,
  emit: (event: StoryEvent) => void,
): Promise<void> {
  emit({ kind: "step-started", step: story.title });
  await runner.run(story);
  emit({ kind: "agent-call-finished" });
}
