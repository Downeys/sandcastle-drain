import { expect, test } from "vitest";
import { drainOrder } from "./drain-order.ts";
import type { Story } from "./story.ts";

test("stories without dependencies drain in number order", () => {
  const stories = [story(3, "third"), story(1, "first"), story(2, "second")];

  expect(ids(drainOrder(stories))).toEqual(["first", "second", "third"]);
});

test("a story drains after its dependencies, even when its number is lower", () => {
  const stories = [
    story(1, "report", ["ledger"]),
    story(2, "ledger"),
    story(3, "polish"),
  ];

  expect(ids(drainOrder(stories))).toEqual(["ledger", "report", "polish"]);
});

test("of the stories whose dependencies have drained, the lowest number goes first", () => {
  const stories = [
    story(1, "right", ["root"]),
    story(2, "join", ["left", "right"]),
    story(3, "left", ["root"]),
    story(4, "root"),
  ];

  expect(ids(drainOrder(stories))).toEqual(["root", "right", "left", "join"]);
});

test("a feature without stories has an empty drain order", () => {
  expect(ids(drainOrder([]))).toEqual([]);
});

function story(
  number: number,
  id: string,
  dependencies: readonly string[] = [],
): Story {
  return {
    id,
    number,
    title: `Story ${id}`,
    status: "ready",
    dependencies,
    text: `## Acceptance criteria\n\n- ${id} works`,
    acceptanceCriteria: [`${id} works`],
    source: `${String(number).padStart(2, "0")}-${id}.md`,
  };
}

function ids(order: ReturnType<typeof drainOrder>): readonly string[] {
  if (order.kind !== "ordered") throw new Error(JSON.stringify(order));
  return order.stories.map((s) => s.id);
}
