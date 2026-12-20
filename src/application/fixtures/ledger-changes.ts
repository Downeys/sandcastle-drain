import type { Changes } from "../../domain/review/changes/changes.ts";

/**
 * The ledger story's changes since it left the feature branch: the one line
 * of `ledger.txt` its implementer wrote.
 */
export const LEDGER_CHANGES: Changes = {
  base: "feature-tip",
  head: "ledger-tip",
  files: [
    {
      kind: "text",
      path: "ledger.txt",
      added: 1,
      deleted: 0,
      diff: "diff --git a/ledger.txt b/ledger.txt\n--- /dev/null\n+++ b/ledger.txt\n+one line\n",
    },
  ],
};
