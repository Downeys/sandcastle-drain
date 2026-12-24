/**
 * The time, and a way to wait for a time: the clock gateway (ADR 0002). drain
 * waits through it for the subscription limit to reset (ADR 0004).
 */
export type Clock = {
  /** The time now. */
  readonly now: () => Date;
  /** Resolves once `now()` has reached the time: at once, if it already has. */
  readonly waitUntil: (time: Date) => Promise<void>;
};
