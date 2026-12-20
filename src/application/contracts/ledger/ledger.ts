import type { LedgerLine } from "../../../domain/accounting/ledger-line/ledger-line.ts";
import type { LedgerWrite } from "./types/ledger-write.ts";

/** A drain's ledger (GLOSSARY.md, ADR 0008). */
export type Ledger = {
  /**
   * Adds a line to the ledger. Lines keep the order they were given in, even
   * when a line is given before the write of the one before it has ended.
   */
  readonly record: (line: LedgerLine) => Promise<LedgerWrite>;
};
