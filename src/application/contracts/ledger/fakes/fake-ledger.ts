import type { LedgerLine } from "../../../../domain/accounting/ledger-line/ledger-line.ts";
import type { Ledger } from "../ledger.ts";
import type { LedgerWrite } from "../types/ledger-write.ts";

/**
 * A ledger that keeps its lines in memory, or that can't be written, for the
 * reason it's given, or whose every write throws the error it's given, as no
 * ledger should. A held ledger keeps every write open until `release`, so a
 * test can see what runs while the ledger writes.
 */
export class FakeLedger implements Ledger {
  readonly #unwritable: string | undefined;
  readonly #rejects: Error | undefined;
  readonly #lines: LedgerLine[] = [];
  /** The writes waiting for `release`, while the ledger is held. */
  #held: (() => void)[] | undefined;
  #pending = 0;

  constructor({
    unwritable,
    rejects,
    held,
  }: {
    readonly unwritable?: string;
    readonly rejects?: Error;
    readonly held?: true;
  } = {}) {
    this.#unwritable = unwritable;
    this.#rejects = rejects;
    this.#held = held === true ? [] : undefined;
  }

  /** The lines it was given, in order. */
  get lines(): readonly LedgerLine[] {
    return this.#lines;
  }

  /** How many writes are still open. */
  get pending(): number {
    return this.#pending;
  }

  /** Lets every held write finish, in order, and every later one at once. */
  readonly release = (): void => {
    const held = this.#held ?? [];
    this.#held = undefined;
    for (const finish of held) finish();
  };

  readonly record = async (line: LedgerLine): Promise<LedgerWrite> => {
    this.#pending += 1;
    try {
      const held = this.#held;
      if (held !== undefined) {
        await new Promise<void>((resolve) => held.push(resolve));
      }
      if (this.#rejects !== undefined) throw this.#rejects;
      if (this.#unwritable !== undefined) {
        return { kind: "unwritable", reason: this.#unwritable };
      }
      this.#lines.push(line);
      return { kind: "written" };
    } finally {
      this.#pending -= 1;
    }
  };
}
