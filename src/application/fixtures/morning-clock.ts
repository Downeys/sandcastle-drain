import { FakeClock } from "../contracts/clock/fakes/fake-clock.ts";

/**
 * A fake clock that starts at 10:30 on the day the tests' agent calls run,
 * before the five-hour window resets.
 */
export function morningClock(): FakeClock {
  return new FakeClock({ start: "2026-12-14T10:30:00.000Z" });
}
