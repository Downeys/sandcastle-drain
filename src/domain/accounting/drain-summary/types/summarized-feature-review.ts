import type { FeatureReviewOutcome } from "../../../review/feature-review-outcome/feature-review-outcome.ts";
import type { LeftFindings } from "./left-findings.ts";
import type { StepTotals } from "./step-totals.ts";
import type { Totals } from "./totals.ts";

/**
 * The feature review (GLOSSARY.md) as a drain summary gives it: what it came
 * to, what it left for a person and its time and tokens, or why it didn't
 * run: `nothing-drained` when no story drained in the drain, and `no-lens`
 * when no lens in the config reviews a feature.
 */
export type SummarizedFeatureReview =
  | {
      readonly kind: "ran";
      /** The branch it worked on, which keeps its work. */
      readonly featureReviewBranch: string;
      readonly outcome: FeatureReviewOutcome;
      readonly left: LeftFindings;
      /** As a story's steps are, in the same order. */
      readonly steps: readonly StepTotals[];
      readonly total: Totals;
    }
  | {
      readonly kind: "not-run";
      readonly because: "nothing-drained" | "no-lens";
    };
