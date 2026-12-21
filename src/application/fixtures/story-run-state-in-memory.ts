import type { CompletedStep } from "../../domain/drains/story-run/types/completed-step.ts";
import type { StoryRunState } from "../story-run-state/story-run-state.ts";

/**
 * A story run's state that keeps its steps in memory, where a test of one
 * step reads them. A step never ends its story run, so `ended` rejects.
 */
export function storyRunStateInMemory(): StoryRunState {
  const steps: CompletedStep[] = [];
  return {
    completed: async (step) => {
      steps.push(step);
    },
    ended: () => Promise.reject(new Error("A step doesn't end its story run.")),
    steps: () => [...steps],
  };
}
