import { criterion } from "./criterion.ts";

/** An implementer's result for a story that's done, as its reply gives it. */
export const done = {
  outcome: "done",
  criteria: [criterion],
  summary: "Each agent call appends a line to ledger.txt.",
};
