import { setTimeout as sleep } from "node:timers/promises";
import type { Clock } from "../../application/contracts/clock/clock.ts";

/** The longest it sleeps before it reads the wall clock again. */
const SLICE_MS = 60_000;

/**
 * The host's clock. It waits in slices of at most a minute and reads the wall
 * clock after each, until the wall clock reaches the time. So a host that
 * slept through the time still wakes on time, a timer that fires a moment
 * early doesn't end the wait, and a wait of days stays under `setTimeout`'s
 * cap of about 24.8 days.
 */
export class SystemClock implements Clock {
  readonly #wallClock: () => Date;
  readonly #sliceMs: number;

  /** Its own test gives it a wall clock and a shorter slice. */
  constructor({
    wallClock = () => new Date(),
    sliceMs = SLICE_MS,
  }: {
    readonly wallClock?: () => Date;
    readonly sliceMs?: number;
  } = {}) {
    this.#wallClock = wallClock;
    this.#sliceMs = sliceMs;
  }

  readonly now = (): Date => this.#wallClock();

  readonly waitUntil = async (time: Date): Promise<void> => {
    for (;;) {
      const leftMs = time.getTime() - this.#wallClock().getTime();
      if (leftMs <= 0) return;
      await sleep(Math.min(leftMs, this.#sliceMs));
    }
  };
}
