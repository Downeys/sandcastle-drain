import type { Disposition } from "../disposition/disposition.ts";
import type { Finding } from "../finding/finding.ts";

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
  const routed = new Set(findings.map(({ id }) => id));
  const answering = (id: string) =>
    dispositions.filter(({ findingId }) => findingId === id).length;
  const covering = findings.flatMap(({ id }) => {
    const count = answering(id);
    if (count === 0) return [`no disposition for ${id}`];
    return count === 1 ? [] : [`${id} has ${count} dispositions`];
  });
  const unknown = new Set(
    dispositions
      .map(({ findingId }) => findingId)
      .filter((id) => !routed.has(id)),
  );
  return [
    ...covering,
    ...[...unknown].map((id) => `${id} isn't a routed finding`),
  ];
}
