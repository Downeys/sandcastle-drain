import type { LensInput } from "../../../../src/application/contracts/agent-runner/types/lens-input.ts";
import { CLOCK_START } from "./clock-start.ts";
import { implementerInput } from "./implementer-input.ts";

/**
 * What the ledger story's lenses are told: the story added `ledger.txt`, and
 * its tests pass.
 */
export const lensInput: LensInput = {
  story: implementerInput.story,
  round: 1,
  numberFrom: 1,
  earlier: [],
  changes: {
    base: "4b825dc642cb6eb9a060e54bf8d69288fbee4904",
    head: "9d1c2e7f5b3a4c6d8e0f1a2b3c4d5e6f7a8b9c0d",
    files: [
      {
        kind: "text",
        path: "ledger.txt",
        added: 1,
        deleted: 0,
        diff: "diff --git a/ledger.txt b/ledger.txt\n--- /dev/null\n+++ b/ledger.txt\n+one line\n",
      },
    ],
  },
  fullChecks: [
    {
      check: { name: "tests", command: "npm test" },
      tier: "full",
      startedAt: CLOCK_START,
      durationMs: 1_500,
      outcome: { kind: "passed" },
      output: "1 passed\n",
      log: "ledger/2-full-tests.log",
    },
  ],
};
