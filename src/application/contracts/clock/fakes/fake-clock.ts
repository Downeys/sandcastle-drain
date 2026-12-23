import type { Clock } from "../clock.ts";

/**
 * A clock that starts at the time it's given and moves only when it waits:
 * each wait ends at once, at the time waited for, or where it is, if that's
 * later. It keeps every time it waited until.
 */
export class FakeClock implements Clock {
  #now: number;
  readonly #waits: Date[] = [];

  constructor({ start }: { readonly start: string }) {
    this.#now = Date.parse(start);
  }

  /** The times it waited until, in order. */
  get waits(): readonly Date[] {
    return this.#waits;
  }

  readonly now = (): Date => new Date(this.#now);

  readonly waitUntil = async (time: Date): Promise<void> => {
    this.#waits.push(time);
    this.#now = Math.max(this.#now, time.getTime());
  };
}
