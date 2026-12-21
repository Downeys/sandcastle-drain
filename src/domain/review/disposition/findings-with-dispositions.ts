import type { Finding } from "../finding/finding.ts";
import type { Disposition } from "./disposition.ts";

/**
 * Each finding routed to the polisher with the polisher's disposition of
 * it, in the findings' order.
 *
 * The polisher's result schema makes its dispositions answer each finding
 * exactly once, so a finding with no disposition, or a disposition of a
 * finding that wasn't routed, is a bug.
 */
export function findingsWithDispositions(
  findings: readonly Finding[],
  dispositions: readonly Disposition[],
): { readonly finding: Finding; readonly disposition: Disposition }[] {
  const unknown = dispositions.find(
    ({ findingId }) => !findings.some(({ id }) => id === findingId),
  );
  if (unknown !== undefined) {
    throw new Error(
      `The polisher answered ${unknown.findingId}, which isn't a routed finding.`,
    );
  }
  return findings.map((finding) => {
    const disposition = dispositions.find(
      ({ findingId }) => findingId === finding.id,
    );
    if (disposition === undefined) {
      throw new Error(`The polisher gave no disposition for ${finding.id}.`);
    }
    return { finding, disposition };
  });
}
