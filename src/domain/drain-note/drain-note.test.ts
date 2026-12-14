import { expect, test } from "vitest";
import { drainNote } from "./drain-note.ts";

const BRANCHES = {
  storyBranch: "story/accounting/ledger",
  featureBranch: "feature/accounting",
};

test("a drained story's note names the feature branch its work landed on", () => {
  const note = drainNote(
    { kind: "drained", summary: "Recorded every agent call." },
    BRANCHES,
  );

  expect(note).toBe("Drained onto feature/accounting.");
});

test("the note of a story that needs a human gives the reason, and names the story branch to look at", () => {
  const note = drainNote(
    {
      kind: "needs-human",
      reason: "the implementer asks: Which currency should totals use?",
    },
    BRANCHES,
  );

  expect(note).toBe(
    "Needs a human: the implementer asks: Which currency should totals use? (see story/accounting/ledger)",
  );
});
