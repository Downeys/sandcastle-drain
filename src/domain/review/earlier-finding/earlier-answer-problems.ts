import type { LensResult } from "../../agents/lens-result/lens-result.ts";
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
  const ids = new Set(earlier.map(({ finding }) => finding.id));
  const answering = (id: string) =>
    answers.filter((answer) => answer.id === id).length;
  const covering = earlier.flatMap(({ finding: { id } }) => {
    const count = answering(id);
    if (count === 0) return [`no answer for ${id}`];
    return count === 1 ? [] : [`${id} is answered ${count} times`];
  });
  const unknown = new Set(
    answers.map(({ id }) => id).filter((id) => !ids.has(id)),
  );
  return [
    ...covering,
    ...[...unknown].map((id) => `${id} isn't one of its earlier findings`),
  ];
}
