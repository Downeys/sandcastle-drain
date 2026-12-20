import type { Finding } from "../../../review/finding/finding.ts";
import type { DeclinedFinding } from "../../../review/declined-finding/declined-finding.ts";

/**
 * The findings a story or the feature review left for a person to decide on
 * (ADR 0005).
 */
export type LeftFindings = {
  /** The findings triage deferred, round by round, in its order. */
  readonly deferred: readonly Finding[];
  /**
   * The findings the polisher declined, with its reasons, but not one its
   * lens reported resolved in the next review round.
   */
  readonly declined: readonly DeclinedFinding[];
};
