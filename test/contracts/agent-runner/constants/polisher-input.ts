import type { PolisherInput } from "../../../../src/application/contracts/agent-runner/types/polisher-input.ts";
import { implementerInput } from "./implementer-input.ts";
import { lensInput } from "./lens-input.ts";
import { ROUTED } from "./routed.ts";

/**
 * What the ledger story's polisher is told: two findings, the changes its
 * lenses reviewed, and the fast checks.
 */
export const polisherInput: PolisherInput = {
  story: implementerInput.story,
  findings: ROUTED,
  changes: lensInput.changes,
  fastChecks: [{ name: "types", command: "npm run typecheck" }],
};
