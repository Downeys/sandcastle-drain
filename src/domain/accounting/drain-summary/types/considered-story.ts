import type { SkipReason } from "../../../drains/drain-event/types/skip-reason.ts";
import type { StoryHeading } from "../../../work/story/types/story-heading.ts";
import type { CompletedStep } from "../../../drains/story-run/types/completed-step.ts";
import type { StoryRunOutcome } from "../../../drains/story-run-outcome/story-run-outcome.ts";

/**
 * A ready story a drain considered: its story run, with how it ended and the
 * steps it completed, or why the drain skipped it.
 */
export type ConsideredStory =
  | {
      readonly kind: "ran";
      readonly story: StoryHeading;
      readonly storyBranch: string;
      readonly outcome: StoryRunOutcome;
      /** The steps its story run completed, in order. */
      readonly steps: readonly CompletedStep[];
    }
  | {
      readonly kind: "skipped";
      readonly story: StoryHeading;
      readonly reason: SkipReason;
    };
