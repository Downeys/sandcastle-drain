import type { SkipReason } from "../../../domain/drains/drain-event/types/skip-reason.ts";
import type { StoryRunOutcome } from "../../../domain/drains/story-run-outcome/story-run-outcome.ts";
import type { Problem } from "../../types/problem.ts";
import type { FeatureReviewResult } from "../../feature-review/types/feature-review-result.ts";

type FeatureHeading = { readonly slug: string; readonly title: string };

/** What draining a feature came to. */
export type DrainFeatureResult =
  | { readonly kind: "nothing-ready"; readonly feature: FeatureHeading }
  | {
      /** drain has no sandbox to run the ready stories in. */
      readonly kind: "no-sandbox";
      readonly feature: FeatureHeading;
      /** The ready stories, in drain order. */
      readonly stories: readonly {
        readonly id: string;
        readonly title: string;
      }[];
    }
  | {
      readonly kind: "finished";
      readonly feature: FeatureHeading;
      readonly featureBranch: string;
      /** A story run for each ready story that started, in drain order. */
      readonly storyRuns: readonly {
        readonly story: { readonly id: string; readonly title: string };
        readonly storyBranch: string;
        readonly outcome: StoryRunOutcome;
      }[];
      /** The ready stories that didn't start, in drain order, and why. */
      readonly skipped: readonly {
        readonly story: { readonly id: string; readonly title: string };
        readonly reason: SkipReason;
      }[];
      /**
       * What the feature review came to, when it ran: after a drain that
       * drained a story, with a lens that applies.
       */
      readonly featureReview?: FeatureReviewResult;
      /**
       * Where a person finds the drain's drain summary (GLOSSARY.md), from
       * the target repo's root.
       */
      readonly drainSummary: string;
    }
  | {
      /** Merging the base branch into the feature branch conflicts. */
      readonly kind: "conflict";
      readonly feature: FeatureHeading;
      readonly featureBranch: string;
      /** The branch that drain merges into the feature branch: main. */
      readonly base: string;
      /** The files that conflict. */
      readonly files: readonly string[];
    }
  | { readonly kind: "invalid"; readonly problems: readonly Problem[] };
