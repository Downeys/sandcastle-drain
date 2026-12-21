import type { Disposition } from "./disposition.ts";
import type { Finding } from "../finding/finding.ts";
import { coverageOf } from "../finding/coverage-of.ts";

/**
 * Why the polisher's dispositions don't answer each finding routed to it
 * exactly once (ADR 0005), in words for the polisher's result retry: the
 * routed findings with none or several, in their order, then each id that
 * names no routed finding, in the order the dispositions give them. Empty
 * when they cover the findings.
 */
export function dispositionProblems(
  dispositions: readonly Disposition[],
  findings: readonly Finding[],
): string[] {
  const { uncovered, unknown } = coverageOf(
    findings.map(({ id }) => id),
    dispositions.map(({ findingId }) => findingId),
  );
  return [
    ...uncovered.map(({ id, count }) =>
      count === 0
        ? `no disposition for ${id}`
        : `${id} has ${count} dispositions`,
    ),
    ...unknown.map((id) => `${id} isn't a routed finding`),
  ];
}
