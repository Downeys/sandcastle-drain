import type { StoryRunOutcome } from "../story-run-outcome/story-run-outcome.ts";
import type { CompletedStep } from "./types/completed-step.ts";

/**
 * A story run (GLOSSARY.md) as far as it has got. drain saves it after every
 * step, and it is the state the next drain reads to resume the story run at
 * its last completed step (ADR 0004).
 */
export type StoryRun = {
  /** The feature's slug. */
  readonly feature: string;
  /** The story's id. */
  readonly story: string;
  /** Which of the story's story runs this is, counting from 1. */
  readonly number: number;
  readonly storyBranch: string;
  /** The steps the story run has completed, in order. */
  readonly steps: readonly CompletedStep[];
  /** How the story run ended, once it has. */
  readonly outcome?: StoryRunOutcome;
};
