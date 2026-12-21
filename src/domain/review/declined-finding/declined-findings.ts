import type { Disposition } from "../disposition/disposition.ts";
import { findingsWithDispositions } from "../disposition/findings-with-dispositions.ts";
import type { Finding } from "../finding/finding.ts";
import type { DeclinedFinding } from "./declined-finding.ts";

/**
 * The routed findings the polisher declined to fix, each whole with its
 * reason, in the findings' order. Each finding must have its disposition,
 * as `findingsWithDispositions` checks.
 */
export function declinedFindings(
  findings: readonly Finding[],
  dispositions: readonly Disposition[],
): DeclinedFinding[] {
  return findingsWithDispositions(findings, dispositions)
    .filter(({ disposition }) => disposition.outcome === "declined")
    .map(({ finding, disposition }) => ({
      finding,
      reason: disposition.reason,
    }));
}
