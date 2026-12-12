import type { StoryEvent } from "../application/story-events.js";

export function renderEvent(event: StoryEvent): string {
  return event.kind === "step-started" ? `> ${event.step}` : "done";
}
