import { expect, test } from "vitest";
import type { Story } from "./story.ts";
import { storyHeadingOf } from "./story-heading-of.ts";

test("names a story by its id and title alone", () => {
  const story: Story = {
    id: "ledger",
    number: 1,
    title: "Record every agent call",
    status: "ready",
    dependencies: ["setup"],
    text: "## Acceptance criteria\n\n- It works.",
    acceptanceCriteria: ["It works."],
    source: "accounting/01-ledger.md",
  };

  expect(storyHeadingOf(story)).toStrictEqual({
    id: "ledger",
    title: "Record every agent call",
  });
});
