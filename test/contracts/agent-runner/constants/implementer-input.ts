import type { ImplementerInput } from "../../../../src/application/contracts/agent-runner/types/implementer-input.ts";
import { LEDGER_STORY } from "./ledger-story.ts";

/** What the ledger story's implementer is told. */
export const implementerInput: ImplementerInput = {
  feature: {
    title: "Accounting",
    description: "drain keeps count of the time and tokens a drain uses.",
  },
  story: {
    id: "ledger",
    number: 1,
    title: LEDGER_STORY,
    status: "ready",
    dependencies: [],
    text: "Every agent call's time and tokens go in the ledger.\n\n## Acceptance criteria\n\n- Each agent call appends one line to the ledger.",
    acceptanceCriteria: ["Each agent call appends one line to the ledger."],
    source: "docs/features/accounting/01-ledger.md",
  },
  drainedStories: [],
  fastChecks: [],
};
