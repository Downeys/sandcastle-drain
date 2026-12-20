import type { Disposition } from "../disposition/disposition.ts";
import type { Finding } from "../finding/finding.ts";
import type { Lens } from "../../agents/lens/lens.ts";
import type { EarlierFinding } from "./types/earlier-finding.ts";

/**
 * A lens's findings that a review round sent to the polisher, newly routed
 * or reopened, each with the polisher's disposition, in their order. A
 * re-running lens is told of these (ADR 0004).
 *
 * The polisher's result schema makes its dispositions cover the findings, so
 * a finding with none is a bug.
 */
export function earlierFindings(
  lens: Lens,
  routed: readonly Finding[],
  dispositions: readonly Disposition[],
): EarlierFinding[] {
  return routed
    .filter((finding) => finding.lens === lens)
    .map((finding) => {
      const disposition = dispositions.find(
        ({ findingId }) => findingId === finding.id,
      );
      if (disposition === undefined) {
        throw new Error(`The polisher gave no disposition for ${finding.id}.`);
      }
      return { finding, disposition };
    });
}
