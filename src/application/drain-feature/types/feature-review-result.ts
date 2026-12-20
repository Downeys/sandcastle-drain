import type { FeatureReviewOutcome } from "../../../domain/review/feature-review-outcome/feature-review-outcome.ts";
import type { Finding } from "../../../domain/review/finding/finding.ts";
import type { DeclinedFinding } from "../../../domain/review/declined-finding/declined-finding.ts";

/**
 * What the feature review (GLOSSARY.md, ADR 0004) came to, and the findings
 * it left for a person, for the drain summary.
 */
export type FeatureReviewResult = {
  /** The branch it worked on, which keeps its work. */
  readonly featureReviewBranch: string;
  readonly outcome: FeatureReviewOutcome;
  /** The findings triage deferred to a person, in its order. */
  readonly deferred: readonly Finding[];
  /** The findings the polisher declined, with its reasons. */
  readonly declined: readonly DeclinedFinding[];
};
