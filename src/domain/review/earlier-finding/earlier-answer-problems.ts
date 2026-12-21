import type { LensResult } from "../../agents/lens-result/lens-result.ts";
import { coverageOf } from "../finding/coverage-of.ts";
import type { EarlierFinding } from "./earlier-finding.ts";

/**
 * Why a lens's answers, its result's `earlier`, don't answer each of its
 * earlier findings exactly once (ADR 0005), in words for the lens's result
 * retry: the earlier findings with no answer or several, in their order, then
 * each id that names no earlier finding, in the order the answers give them.
 * Empty when they cover them. A lens with no earlier findings, as in a
 * story's first round, leaves `earlier` empty.
 */
export function earlierAnswerProblems(
  answers: LensResult["earlier"],
  earlier: readonly EarlierFinding[],
): string[] {
  const { uncovered, unknown } = coverageOf(
    earlier.map(({ finding }) => finding.id),
    answers.map(({ id }) => id),
  );
  return [
    ...uncovered.map(({ id, count }) =>
      count === 0 ? `no answer for ${id}` : `${id} is answered ${count} times`,
    ),
    ...unknown.map((id) => `${id} isn't one of its earlier findings`),
  ];
}
