import { CLOCK_START } from "../constants/clock-start.ts";

/** A clock that reads CLOCK_START, then moves on 250 ms each time it's read. */
export function tickingClock(): () => Date {
  let next = Date.parse(CLOCK_START);
  return () => {
    const now = new Date(next);
    next += 250;
    return now;
  };
}
