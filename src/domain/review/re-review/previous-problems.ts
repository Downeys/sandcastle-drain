import type { LensResult } from "../../agents/lens-result/lens-result.ts";
import type { EarlierFinding } from "./types/earlier-finding.ts";

/**
 * Why a lens's `previous` doesn't answer each of its earlier findings exactly
 * once (ADR 0005), in words for the lens's result retry: the earlier findings
 * with no answer or several, in their order, then each id that names no
 * earlier finding, in the order `previous` gives them. Empty when it covers
 * them. A lens with no earlier findings, as in a story's first round, leaves
 * `previous` empty.
 */
export function previousProblems(
  previous: LensResult["previous"],
  earlier: readonly EarlierFinding[],
): string[] {
  const ids = new Set(earlier.map(({ finding }) => finding.id));
  const answering = (id: string) =>
    previous.filter((answer) => answer.id === id).length;
  const covering = earlier.flatMap(({ finding: { id } }) => {
    const count = answering(id);
    if (count === 0) return [`no answer for ${id}`];
    return count === 1 ? [] : [`${id} is answered ${count} times`];
  });
  const unknown = new Set(
    previous.map(({ id }) => id).filter((id) => !ids.has(id)),
  );
  return [
    ...covering,
    ...[...unknown].map((id) => `${id} isn't one of its earlier findings`),
  ];
}
