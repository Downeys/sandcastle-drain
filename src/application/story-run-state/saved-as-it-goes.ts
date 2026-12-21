import type { StoryRun } from "../../domain/drains/story-run/story-run.ts";
import type { StoryRunRepository } from "../contracts/story-run-repository/story-run-repository.ts";
import type { StoryRunState } from "./story-run-state.ts";

/** The state of a story run that has started, saved at each change. */
export function savedAsItGoes(
  storyRuns: StoryRunRepository,
  started: StoryRun,
): StoryRunState {
  let storyRun = started;
  const save = async (next: StoryRun): Promise<void> => {
    await storyRuns.save(next);
    storyRun = next;
  };
  return {
    completed: (step) =>
      save({ ...storyRun, steps: [...storyRun.steps, step] }),
    ended: (outcome) => save({ ...storyRun, outcome }),
    steps: () => storyRun.steps,
  };
}
