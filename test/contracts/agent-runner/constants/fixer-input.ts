import type { FixerInput } from "../../../../src/application/contracts/agent-runner/types/fixer-input.ts";
import { failingRun } from "../utils/failing-run.ts";
import { FULL_CHECKS } from "./full-checks.ts";
import { implementerInput } from "./implementer-input.ts";

/** What the ledger story's fixer is told: its tests fail. */
export const fixerInput: FixerInput = {
  story: implementerInput.story,
  fullChecks: FULL_CHECKS,
  failing: [
    failingRun(
      "tests",
      1,
      "FAIL src/ledger.test.ts > appends a line\nAssertionError: expected '' to be 'one line'\n",
    ),
  ],
};
