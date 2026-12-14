import type { RateLimitWindow } from "./rate-limit-window.ts";

/** A `rate_limit_event`'s `rate_limit_info`. `resetsAt` is in Unix seconds. */
export type RateLimitInfo = {
  readonly status?: "allowed" | "allowed_warning" | "rejected";
  readonly resetsAt?: number;
  readonly rateLimitType?: "five_hour" | "seven_day";
  readonly unifiedWindows?: {
    readonly five_hour?: RateLimitWindow;
    readonly seven_day?: RateLimitWindow;
  };
};
