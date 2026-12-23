/**
 * The subscription limit (GLOSSARY.md) that an agent call reached: the window
 * that ran out, and when it resets.
 */
export type SubscriptionLimit = {
  /** Such as `five-hour`, `seven-day`, or `seven-day-opus`. */
  readonly window: string;
  /** In ISO 8601, in UTC. */
  readonly resetsAt: string;
};
