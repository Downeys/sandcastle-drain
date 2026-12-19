import type { LensCopies } from "./lens-copies.ts";

/** A review round's lens copies, or why they couldn't be added. */
export type LensCopiesAddition =
  | { readonly kind: "added"; readonly copies: LensCopies }
  | { readonly kind: "failed"; readonly reason: string };
