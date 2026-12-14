import { expect, test } from "vitest";
import type { Story } from "../story/story.ts";
import type { StoryStatus } from "../story/types/story-status.ts";
import { waitingOn } from "./waiting-on.ts";

test("a story waits on a dependency that needs a human", () => {
  const report = story(2, "report", "ready", ["ledger"]);
  const stories = [story(1, "ledger", "needs-human"), report];

  expect(ids(waitingOn(report, stories))).toEqual(["ledger"]);
});

test("a story waits on what holds back a ready dependency, which isn't named", () => {
  const total = story(3, "total", "ready", ["report"]);
  const stories = [
    story(1, "ledger", "needs-human"),
    story(2, "report", "ready", ["ledger"]),
    total,
  ];

  expect(ids(waitingOn(total, stories))).toEqual(["ledger"]);
});

test("a story waits on what a drained dependency depends on, if that isn't drained", () => {
  const total = story(3, "total", "ready", ["report"]);
  const stories = [
    story(1, "ledger", "needs-human"),
    story(2, "report", "drained", ["ledger"]),
    total,
  ];

  expect(ids(waitingOn(total, stories))).toEqual(["ledger"]);
});

test.each(["draft", "in-progress"] as const)(
  "a story waits on a dependency that is %s",
  (status) => {
    const report = story(2, "report", "ready", ["ledger"]);
    const stories = [story(1, "ledger", status), report];

    expect(ids(waitingOn(report, stories))).toEqual(["ledger"]);
  },
);

test("a story waits on a dependency that isn't ready along with what holds that back", () => {
  const total = story(3, "total", "ready", ["sketch"]);
  const stories = [
    story(1, "ledger", "needs-human"),
    story(2, "sketch", "draft", ["ledger"]),
    total,
  ];

  expect(ids(waitingOn(total, stories))).toEqual(["ledger", "sketch"]);
});

test("a story waits on every dependency that holds it back, in number order", () => {
  const total = story(4, "total", "ready", ["report", "ledger", "budget"]);
  const stories = [
    story(1, "ledger", "needs-human"),
    story(2, "budget", "drained"),
    story(3, "report", "draft"),
    total,
  ];

  expect(ids(waitingOn(total, stories))).toEqual(["ledger", "report"]);
});

test("a story whose dependencies have all drained waits on nothing", () => {
  const total = story(3, "total", "ready", ["report"]);
  const stories = [
    story(1, "ledger", "drained"),
    story(2, "report", "drained", ["ledger"]),
    total,
  ];

  expect(waitingOn(total, stories)).toEqual([]);
});

test("a story without dependencies waits on nothing", () => {
  const ledger = story(1, "ledger", "ready");

  expect(
    waitingOn(ledger, [ledger, story(2, "report", "needs-human")]),
  ).toEqual([]);
});

// In drain order a ready dependency has always had its turn first, but the
// policy doesn't count on it.
test("a story waits on a ready dependency that nothing holds back", () => {
  const total = story(3, "total", "ready", ["report"]);
  const stories = [
    story(1, "ledger", "drained"),
    story(2, "report", "ready", ["ledger"]),
    total,
  ];

  expect(ids(waitingOn(total, stories))).toEqual(["report"]);
});

function ids(stories: readonly Story[]): string[] {
  return stories.map((s) => s.id);
}

function story(
  number: number,
  id: string,
  status: StoryStatus,
  dependencies: readonly string[] = [],
): Story {
  return {
    id,
    number,
    title: `Story ${id}`,
    status,
    dependencies,
    text: `## Acceptance criteria\n\n- ${id} works`,
    acceptanceCriteria: [`${id} works`],
    source: `accounting/${String(number).padStart(2, "0")}-${id}.md`,
  };
}
