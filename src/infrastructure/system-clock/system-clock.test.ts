import { describe, expect, test } from "vitest";
import { SystemClock } from "./system-clock.ts";

const HOUR_MS = 60 * 60 * 1000;

describe("SystemClock", () => {
  test("a wall clock that jumps past the time during a slice ends the wait, as when the host slept through it", async () => {
    let wall = Date.parse("2026-12-21T12:17:00.000Z");
    const clock = new SystemClock({
      wallClock: () => new Date(wall),
      sliceMs: 20,
    });
    const waiting = clock.waitUntil(new Date(wall + HOUR_MS));

    // The host wakes two hours later, mid-slice.
    wall += 2 * HOUR_MS;

    await expect(waiting).resolves.toBeUndefined();
  });

  test("a time two slices away isn't reached after one", async () => {
    const clock = new SystemClock({ sliceMs: 30 });
    const time = new Date(Date.now() + 60);

    await clock.waitUntil(time);

    expect(Date.now()).toBeGreaterThanOrEqual(time.getTime());
  });
});
