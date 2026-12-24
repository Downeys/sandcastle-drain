import type { ScriptedCall } from "../../../stub-claude/types/scripted-call.ts";
import { SESSION_LIMIT } from "./session-limit.ts";

/** When the five-hour window resets: 2026-12-13T05:10:00Z, not 4:30am. */
const FIVE_HOUR_RESET = 1797138600;

/**
 * What an agent call's stream holds when it hits the subscription limit, as
 * spike 4's replay of a real limit hit showed it (ADR 0004): the limit's
 * error in place of a reply, then an error `result` event with
 * `api_error_status` 429 and no `terminal_reason`. Before them, a
 * `rate_limit_event` says the five-hour window is rejected, which no
 * recording has shown yet.
 */
export const LIMIT_HIT = {
  stream: [
    {
      rateLimit: {
        status: "rejected",
        resetsAt: FIVE_HOUR_RESET,
        rateLimitType: "five_hour",
        unifiedWindows: {
          five_hour: {
            utilization: 1,
            resetsAt: FIVE_HOUR_RESET,
            status: "rejected",
          },
          seven_day: {
            utilization: 0.49,
            resetsAt: 1797382800,
            status: "allowed",
          },
        },
      },
    },
    { rateLimitError: SESSION_LIMIT },
  ],
  result: { is_error: true, api_error_status: 429, result: SESSION_LIMIT },
  resultWithout: ["terminal_reason"],
} as const satisfies Required<
  Pick<ScriptedCall, "stream" | "result" | "resultWithout">
>;
