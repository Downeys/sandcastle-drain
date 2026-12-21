import type { Finding } from "../finding/finding.ts";
import type { LensResult } from "../../agents/lens-result/lens-result.ts";
import type { EarlierFinding } from "./earlier-finding.ts";

/**
 * A lens's reopened findings (GLOSSARY.md), in the order of its earlier
 * findings: each one the polisher said it fixed that the lens's answers, its
 * result's `earlier`, report unresolved. They go to the polisher again, with
 * their ids.
 *
 * A finding the polisher declined isn't reopened, whatever the lens says
 * (ADR 0004). It stays with a person, and the drain summary leaves it out
 * once the lens reports it resolved.
 */
export function reopenedFindings(
  earlier: readonly EarlierFinding[],
  answers: LensResult["earlier"],
): Finding[] {
  return earlier
    .filter(
      ({ finding, disposition }) =>
        disposition.outcome === "fixed" &&
        answers.some(({ id, resolved }) => id === finding.id && !resolved),
    )
    .map(({ finding }) => finding);
}
