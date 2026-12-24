import type { SubscriptionLimit } from "../../../../src/domain/agents/subscription-limit/subscription-limit.ts";

/** The limit that LIMIT_HIT's `rate_limit_event` says ran out. */
export const FIVE_HOUR_LIMIT: SubscriptionLimit = {
  window: "five-hour",
  resetsAt: "2026-12-13T05:10:00.000Z",
};
