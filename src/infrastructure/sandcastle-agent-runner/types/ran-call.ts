import type { CallEnd } from "./call-end.ts";
import type { ResultEvent } from "./result-event.ts";

/** An agent call that ran, as `runAgent` gives it back. */
export type RanCall = {
  readonly end: CallEnd;
  /** When the call started, in ISO 8601 UTC. */
  readonly startedAt: string;
  readonly durationMs: number;
  /** The call's last `result` event, if it printed one. */
  readonly result?: ResultEvent;
  /** The call's session, if its stream showed one. */
  readonly session?: string;
  readonly compactions: number;
  /** The call's transcript, as a POSIX path from the drain's folder. */
  readonly transcript: string;
  /**
   * The patch of what the call left behind, as a POSIX path from the drain's
   * folder, if it left anything.
   */
  readonly leftovers?: string;
};
