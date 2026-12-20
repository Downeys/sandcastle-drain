import type { StoryRun } from "../../../domain/drains/story-run/story-run.ts";
import type { StoryRunRead } from "./types/story-run-read.ts";

/**
 * Where each story run's state is kept between drains (ADR 0004). A write
 * that fails throws, and stops the drain.
 */
export type StoryRunRepository = {
  /**
   * Starts a story's next story run, numbered after its earlier ones, and
   * saves it with no steps.
   */
  readonly start: (run: {
    /** The feature's slug. */
    readonly feature: string;
    /** The story's id. */
    readonly story: string;
    readonly storyBranch: string;
  }) => Promise<StoryRun>;
  /**
   * Saves a story run whole, over its last save. A save cut short leaves
   * the last one as it was.
   */
  readonly save: (storyRun: StoryRun) => Promise<void>;
  /** A story's highest-numbered story run, as it was last saved. */
  readonly latest: (feature: string, story: string) => Promise<StoryRunRead>;
};
