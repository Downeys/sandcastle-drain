import type { Disposition } from "../disposition/disposition.ts";
import { findingsWithDispositions } from "../disposition/findings-with-dispositions.ts";
import type { Finding } from "../finding/finding.ts";
import type { Lens } from "../../agents/lens/lens.ts";
import type { EarlierFinding } from "./earlier-finding.ts";

/**
 * A lens's earlier findings (GLOSSARY.md): its findings that a review round
 * sent to the polisher, newly routed or reopened, each with the polisher's
 * disposition, in their order. A re-running lens is told of these
 * (ADR 0004). Each routed finding must have its disposition, as
 * `findingsWithDispositions` checks.
 */
export function earlierFindings(
  lens: Lens,
  routed: readonly Finding[],
  dispositions: readonly Disposition[],
): EarlierFinding[] {
  return findingsWithDispositions(routed, dispositions).filter(
    ({ finding }) => finding.lens === lens,
  );
}
