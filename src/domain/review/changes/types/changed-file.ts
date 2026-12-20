/**
 * A file a branch added, changed or deleted, with its path from the repo's
 * root, `/` between folders, and its diff from `diff --git a/<path> b/<path>`
 * on.
 */
export type ChangedFile =
  | {
      readonly kind: "text";
      readonly path: string;
      /** How many lines the branch added. */
      readonly added: number;
      /** How many lines the branch deleted. */
      readonly deleted: number;
      readonly diff: string;
    }
  | {
      readonly kind: "binary";
      readonly path: string;
      /** A diff that only says the file differs. */
      readonly diff: string;
    };
