import type { LedgerLine } from "../../../../domain/ledger-line/ledger-line.ts";
import type { Ledger } from "../ledger.ts";
import type { LedgerWrite } from "../types/ledger-write.ts";

/**
 * A ledger that keeps its lines in memory, or that can't be written, for the
 * reason it's given.
 */
export class FakeLedger implements Ledger {
  readonly #unwritable: string | undefined;
  readonly #lines: LedgerLine[] = [];

  constructor({ unwritable }: { readonly unwritable?: string } = {}) {
    this.#unwritable = unwritable;
  }

  /** The lines it was given, in order. */
  get lines(): readonly LedgerLine[] {
    return this.#lines;
  }

  readonly record = async (line: LedgerLine): Promise<LedgerWrite> => {
    if (this.#unwritable !== undefined) {
      return { kind: "unwritable", reason: this.#unwritable };
    }
    this.#lines.push(line);
    return { kind: "written" };
  };
}
