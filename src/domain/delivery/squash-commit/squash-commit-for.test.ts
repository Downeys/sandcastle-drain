import { expect, test } from "vitest";
import type { Story } from "../../work/story/story.ts";
import { squashCommitFor } from "./squash-commit-for.ts";

test("takes the subject that the implementer proposes, and its summary", () => {
  const commit = squashCommitFor(story("Record every agent call"), {
    kind: "drained",
    summary: "Added a ledger.",
    subject: "feat(ledger): record every agent call",
  });

  expect(commit).toEqual({
    kind: "story",
    story: "ledger",
    subject: "feat(ledger): record every agent call",
    summary: "Added a ledger.",
  });
});

test("takes the story's title when the implementer proposes no subject", () => {
  const commit = squashCommitFor(story("Record every agent call"), {
    kind: "drained",
    summary: "Added a ledger.",
  });

  expect(commit).toEqual({
    kind: "story",
    story: "ledger",
    subject: "Record every agent call",
    summary: "Added a ledger.",
  });
});

test("puts a title that runs over several lines on one", () => {
  const commit = squashCommitFor(story("Record every\n  agent call "), {
    kind: "drained",
    summary: "Added a ledger.",
  });

  expect(commit.subject).toBe("Record every agent call");
});

function story(title: string): Story {
  return {
    id: "ledger",
    number: 1,
    title,
    status: "ready",
    dependencies: [],
    text: "## Acceptance criteria\n\n- It works.",
    acceptanceCriteria: ["It works."],
    source: "accounting/01-ledger.md",
  };
}
