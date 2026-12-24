import type { SubscriptionLimit } from "../../domain/agents/subscription-limit/subscription-limit.ts";

/**
 * The subscription limit's five-hour window, which resets at 15:00 on the
 * day the tests' agent calls run.
 */
export const FIVE_HOUR_LIMIT: SubscriptionLimit = {
  window: "five-hour",
  resetsAt: "2026-12-14T15:00:00.000Z",
};
