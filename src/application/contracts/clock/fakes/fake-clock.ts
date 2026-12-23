import type { Clock } from "../clock.ts";

/**
 * A clock that starts at the time it's given and moves only when it waits:
 * each wait ends at the time waited for, or where it is, if that's later. A
 * wait ends at once, or once `whileWaiting` has settled, if the test gives
 * it, so the test can act during the wait. It keeps every time it waited
 * until.
 */
export class FakeClock implements Clock {
  #now: number;
  readonly #whileWaiting: ((time: Date) => Promise<void>) | undefined;
  readonly #waits: Date[] = [];

  constructor({
    start,
    whileWaiting,
  }: {
    readonly start: string;
    readonly whileWaiting?: (time: Date) => Promise<void>;
  }) {
    this.#now = Date.parse(start);
    this.#whileWaiting = whileWaiting;
  }

  /** The times it waited until, in order. */
  get waits(): readonly Date[] {
    return this.#waits;
  }

  readonly now = (): Date => new Date(this.#now);

  readonly waitUntil = async (time: Date): Promise<void> => {
    this.#waits.push(time);
    await this.#whileWaiting?.(time);
    this.#now = Math.max(this.#now, time.getTime());
  };
}
