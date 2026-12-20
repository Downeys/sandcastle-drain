import type { SkipReason } from "../../../drains/drain-event/types/skip-reason.ts";
import type { StoryHeading } from "../../../work/story/types/story-heading.ts";
import type { StoryRunOutcome } from "../../../drains/story-run-outcome/story-run-outcome.ts";
import type { LeftFindings } from "./left-findings.ts";
import type { StepTotals } from "./step-totals.ts";
import type { Totals } from "./totals.ts";

/**
 * A ready story the drain considered, as its drain summary gives it: how its
 * story run ended, what it left for a person, and its time and tokens, or
 * why it was skipped.
 */
export type SummarizedStory =
  | {
      readonly kind: "ran";
      readonly story: StoryHeading;
      readonly storyBranch: string;
      readonly outcome: StoryRunOutcome;
      readonly left: LeftFindings;
      /**
       * Its steps' time and tokens, in a fixed order: the implementer, the
       * check tiers, the fixer, the lenses in the order drain lists them,
       * then the polisher. A step without a ledger line is left out.
       */
      readonly steps: readonly StepTotals[];
      readonly total: Totals;
    }
  | {
      readonly kind: "skipped";
      readonly story: StoryHeading;
      readonly reason: SkipReason;
    };
