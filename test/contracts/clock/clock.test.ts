// The Clock contract's suite (.claude/rules/testing.md): every clock tells the
// time, and waits until a time.
import { describe, expect, test } from "vitest";
import type { Clock } from "../../../src/application/contracts/clock/clock.ts";
import { FakeClock } from "../../../src/application/contracts/clock/fakes/fake-clock.ts";
import { SystemClock } from "../../../src/infrastructure/system-clock/system-clock.ts";

type Implementation = {
  readonly name: string;
  readonly arrange: () => Clock;
  /** How far ahead a wait goes: the fake's waits cost nothing, the system's real time. */
  readonly aheadMs: number;
};

const HOUR_MS = 60 * 60 * 1000;

const implementations: readonly Implementation[] = [
  {
    name: "FakeClock",
    arrange: () => new FakeClock({ start: "2026-12-21T12:17:00.000Z" }),
    aheadMs: 2 * HOUR_MS,
  },
  { name: "SystemClock", arrange: () => new SystemClock(), aheadMs: 50 },
];

describe.each(implementations)("$name", ({ arrange, aheadMs }) => {
  test("waiting until a time already past ends at once", async () => {
    const clock = arrange();
    const before = clock.now();

    await clock.waitUntil(new Date(before.getTime() - HOUR_MS));

    expect(clock.now().getTime() - before.getTime()).toBeLessThan(1_000);
  });

  test("after waiting until a time, it's at least that time", async () => {
    const clock = arrange();
    const time = new Date(clock.now().getTime() + aheadMs);

    await clock.waitUntil(time);

    expect(clock.now().getTime()).toBeGreaterThanOrEqual(time.getTime());
  });

  test("the time never goes backwards, not even after waiting until a time already past", async () => {
    const clock = arrange();
    const readings = [clock.now().getTime()];

    await clock.waitUntil(new Date(readings[0]! + aheadMs));
    readings.push(clock.now().getTime());
    await clock.waitUntil(new Date(readings[0]! - HOUR_MS));
    readings.push(clock.now().getTime());

    expect(readings).toEqual(readings.toSorted((a, b) => a - b));
  });
});
