import { describe, expect, test } from "vitest";
import type { LimitReport } from "./types/limit-report.ts";
import { subscriptionLimitOf } from "./subscription-limit-of.ts";

// Copied from Claude Code 2.1.346's recorded `rate_limit_event`
// (test/stub-claude/fixtures/recorded-events.json), in drain's names.
const FIVE_HOUR_RESET = 1797138600; // 2026-12-13T05:10:00Z
const SEVEN_DAY_RESET = 1797382800; // 2026-12-16T01:00:00Z

describe("subscriptionLimitOf", () => {
  test("the recorded event gives the window it names, and its reset", () => {
    const recorded: LimitReport = {
      status: "allowed",
      window: "five_hour",
      resetsAt: FIVE_HOUR_RESET,
      windows: [
        { name: "five_hour", status: "allowed", resetsAt: FIVE_HOUR_RESET },
        { name: "seven_day", status: "allowed", resetsAt: SEVEN_DAY_RESET },
      ],
    };

    expect(subscriptionLimitOf(recorded)).toEqual({
      window: "five-hour",
      resetsAt: "2026-12-13T05:10:00.000Z",
    });
  });

  test("a rejected window wins over the one the event names", () => {
    const sevenDayRejected: LimitReport = {
      status: "allowed",
      window: "five_hour",
      resetsAt: FIVE_HOUR_RESET,
      windows: [
        { name: "five_hour", status: "allowed", resetsAt: FIVE_HOUR_RESET },
        { name: "seven_day", status: "rejected", resetsAt: SEVEN_DAY_RESET },
      ],
    };

    expect(subscriptionLimitOf(sevenDayRejected)).toEqual({
      window: "seven-day",
      resetsAt: "2026-12-16T01:00:00.000Z",
    });
  });

  test("of two rejected windows, the one that resets last wins", () => {
    const bothRejected: LimitReport = {
      status: "rejected",
      window: "five_hour",
      resetsAt: FIVE_HOUR_RESET,
      windows: [
        { name: "five_hour", status: "rejected", resetsAt: FIVE_HOUR_RESET },
        { name: "seven_day", status: "rejected", resetsAt: SEVEN_DAY_RESET },
      ],
    };

    expect(subscriptionLimitOf(bothRejected)).toEqual({
      window: "seven-day",
      resetsAt: "2026-12-16T01:00:00.000Z",
    });
  });

  test("a window it doesn't know keeps its name, with hyphens", () => {
    const opusRejected: LimitReport = {
      windows: [
        { name: "five_hour", status: "allowed", resetsAt: FIVE_HOUR_RESET },
        {
          name: "seven_day_opus",
          status: "rejected",
          resetsAt: SEVEN_DAY_RESET,
        },
      ],
    };

    expect(subscriptionLimitOf(opusRejected)).toEqual({
      window: "seven-day-opus",
      resetsAt: "2026-12-16T01:00:00.000Z",
    });
  });

  test("an event with no reset anywhere gives no limit", () => {
    const noReset: LimitReport = {
      status: "rejected",
      window: "five_hour",
      windows: [{ name: "five_hour", status: "rejected" }],
    };

    expect(subscriptionLimitOf(noReset)).toBeUndefined();
  });

  test("no event gives no limit", () => {
    expect(subscriptionLimitOf(undefined)).toBeUndefined();
  });
});
