/**
 * Whether answers by finding id, such as the polisher's dispositions or a
 * lens's answers to its earlier findings, answer each finding exactly once
 * (ADR 0005). `uncovered` holds each finding answered never or more than
 * once, with its count, in the findings' order. `unknown` holds each
 * answered id that names no finding, once, in the answers' order. Both are
 * empty when the answers cover the findings.
 */
export function coverageOf(
  /** The ids of the findings to answer, in order. */
  findings: readonly string[],
  /** The finding id of each answer, in order. */
  answers: readonly string[],
): {
  readonly uncovered: readonly {
    readonly id: string;
    readonly count: number;
  }[];
  readonly unknown: readonly string[];
} {
  const known = new Set(findings);
  return {
    uncovered: findings
      .map((id) => ({
        id,
        count: answers.filter((each) => each === id).length,
      }))
      .filter(({ count }) => count !== 1),
    unknown: [...new Set(answers.filter((id) => !known.has(id)))],
  };
}
