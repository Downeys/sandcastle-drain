/** Whether a ledger wrote a line, or why it couldn't. */
export type LedgerWrite =
  | { readonly kind: "written" }
  | { readonly kind: "unwritable"; readonly reason: string };
