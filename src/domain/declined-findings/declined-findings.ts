import type { Disposition } from "../disposition/disposition.ts";
import type { Finding } from "../finding/finding.ts";
import type { DeclinedFinding } from "../types/declined-finding.ts";

/**
 * The routed findings the polisher declined to fix, each whole with its
 * reason, in the findings' order.
 *
 * The polisher's result schema makes its dispositions cover the findings, so
 * a disposition for a finding that wasn't routed is a bug.
 */
export function declinedFindings(
  findings: readonly Finding[],
  dispositions: readonly Disposition[],
): DeclinedFinding[] {
  const unknown = dispositions.find(
    ({ findingId }) => !findings.some(({ id }) => id === findingId),
  );
  if (unknown !== undefined) {
    throw new Error(
      `The polisher answered ${unknown.findingId}, which isn't a routed finding.`,
    );
  }
  return findings.flatMap((finding) =>
    dispositions
      .filter(
        ({ findingId, outcome }) =>
          findingId === finding.id && outcome === "declined",
      )
      .map(({ reason }) => ({ finding, reason })),
  );
}
