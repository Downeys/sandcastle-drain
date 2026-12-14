/** What came of cutting a branch. */
export type BranchCreation =
  | { readonly kind: "created" }
  /** The branch was there already, and is left as it was. */
  | { readonly kind: "exists" }
  /** The branch to cut it from isn't there. */
  | { readonly kind: "missing-base" };
