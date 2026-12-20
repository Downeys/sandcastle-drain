import type { Disposition } from "../../review/disposition/disposition.ts";
import type { Finding } from "../../review/finding/finding.ts";
import type { SquashCommit } from "./squash-commit.ts";
import { FEATURE_REVIEW_SUBJECT } from "./constants/feature-review-subject.ts";

/**
 * The squash commit that lands the feature review's polish on the feature
 * branch (ADR 0006). Its subject is the one the polisher proposes, or else
 * one that names the feature review. Its body lists each finding the
 * polisher fixed, `- <summary>` on one line, in the findings' order, and is
 * empty when it fixed none.
 */
export function featureReviewCommitFor({
  feature,
  subject,
  findings,
  dispositions,
}: {
  /** The feature's slug. */
  readonly feature: string;
  /** The subject the polisher's result proposes, if any. */
  readonly subject?: string;
  /** The findings the polisher was sent, in triage's order. */
  readonly findings: readonly Finding[];
  /** The polisher's answer to each of them. */
  readonly dispositions: readonly Disposition[];
}): SquashCommit {
  const fixed = new Set(
    dispositions
      .filter(({ outcome }) => outcome === "fixed")
      .map(({ findingId }) => findingId),
  );
  return {
    kind: "feature-review",
    feature,
    subject: subject ?? FEATURE_REVIEW_SUBJECT,
    summary: findings
      .filter(({ id }) => fixed.has(id))
      // A summary can run over several lines. Each line of the body is one.
      .map(({ summary }) => `- ${summary.replaceAll(/\s+/g, " ").trim()}`)
      .join("\n"),
  };
}
