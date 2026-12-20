import type { SummarizedFeatureReview } from "./types/summarized-feature-review.ts";
import type { SummarizedStory } from "./types/summarized-story.ts";
import type { Totals } from "./types/totals.ts";

/**
 * A drain's drain summary (GLOSSARY.md), which a drain that runs to its end
 * writes for a person: what became of each story and of the feature review,
 * the findings left for a person, and the time and tokens of each story and
 * step, from the ledger (ADR 0008).
 */
export type DrainSummary = {
  /** The drain's id, the UTC time it started, such as `2026-12-14T103205Z`. */
  readonly drain: string;
  readonly feature: { readonly slug: string; readonly title: string };
  readonly featureBranch: string;
  /** Every ready story the drain considered, in drain order. */
  readonly stories: readonly SummarizedStory[];
  readonly featureReview: SummarizedFeatureReview;
  /** The whole drain's time and tokens: every one of its ledger lines. */
  readonly total: Totals;
};
