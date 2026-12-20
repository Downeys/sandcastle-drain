import type { CompletedStep } from "../../../domain/drains/story-run/types/completed-step.ts";
import type { StoryRunOutcome } from "../../../domain/drains/story-run-outcome/story-run-outcome.ts";

/** A story run's state as it goes, which saves itself whole at each change. */
export type StoryRunState = {
  /** Saves the story run with this step completed after its others. */
  readonly completed: (step: CompletedStep) => Promise<void>;
  /** Saves the story run with how it ended. */
  readonly ended: (outcome: StoryRunOutcome) => Promise<void>;
  /** The steps the story run has completed, in order, as last saved. */
  readonly steps: () => readonly CompletedStep[];
};
