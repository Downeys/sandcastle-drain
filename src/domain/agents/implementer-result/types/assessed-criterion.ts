/** One acceptance criterion, as an agent judged it. */
export type AssessedCriterion = {
  readonly criterion: string;
  readonly met: boolean;
  /** What shows it is met, or why it isn't. */
  readonly evidence: string;
};
