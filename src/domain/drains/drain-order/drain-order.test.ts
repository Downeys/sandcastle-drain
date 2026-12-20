import { expect, test } from "vitest";
import { drainOrder } from "./drain-order.ts";
import type { Story } from "../../work/story/story.ts";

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

test("stories that share an id can't be ordered", () => {
  const first = story(1, "ledger");
  const second = story(2, "ledger");

  expect(drainOrder([first, story(3, "polish"), second])).toEqual({
    kind: "unorderable",
    problems: [{ kind: "duplicate-id", stories: [first, second] }],
  });
});

test("stories that share a number can't be ordered", () => {
  const ledger = story(2, "ledger");
  const polish = story(2, "polish");

  expect(drainOrder([story(1, "setup"), polish, ledger])).toEqual({
    kind: "unorderable",
    problems: [{ kind: "duplicate-number", stories: [polish, ledger] }],
  });
});

test("a story that depends on no story in its feature can't be ordered", () => {
  const report = story(2, "report", ["ledger", "ledgr"]);

  expect(drainOrder([story(1, "ledger"), report])).toEqual({
    kind: "unorderable",
    problems: [
      { kind: "unknown-dependency", story: report, dependency: "ledgr" },
    ],
  });
});

test("every problem comes back at once, in the order of the first story each names", () => {
  const report = story(1, "report", ["ledgr"]);
  const ledger = story(2, "ledger");
  const polish = story(3, "polish");
  const fix = story(3, "fix");
  const otherLedger = story(4, "ledger");

  expect(drainOrder([otherLedger, fix, polish, ledger, report])).toEqual({
    kind: "unorderable",
    problems: [
      { kind: "unknown-dependency", story: report, dependency: "ledgr" },
      { kind: "duplicate-id", stories: [ledger, otherLedger] },
      { kind: "duplicate-number", stories: [fix, polish] },
    ],
  });
});

test("a story that depends on itself is a cycle", () => {
  const ledger = story(1, "ledger", ["ledger"]);

  expect(drainOrder([ledger, story(2, "polish")])).toEqual({
    kind: "unorderable",
    problems: [{ kind: "cycle", stories: [ledger] }],
  });
});

test("a cycle names the stories in it, and not the stories that depend on it", () => {
  const ledger = story(1, "ledger", ["report"]);
  const report = story(2, "report", ["ledger"]);

  expect(drainOrder([ledger, report, story(3, "polish", ["report"])])).toEqual({
    kind: "unorderable",
    problems: [{ kind: "cycle", stories: [ledger, report] }],
  });
});

test("a cycle runs from its lowest number along the dependencies", () => {
  const ledger = story(1, "ledger", ["polish"]);
  const report = story(2, "report", ["ledger"]);
  const polish = story(3, "polish", ["report"]);

  expect(drainOrder([report, polish, ledger])).toEqual({
    kind: "unorderable",
    problems: [{ kind: "cycle", stories: [ledger, polish, report] }],
  });
});

test("separate cycles are separate problems", () => {
  const ledger = story(1, "ledger", ["report"]);
  const report = story(2, "report", ["ledger"]);
  const polish = story(3, "polish", ["fix"]);
  const fix = story(4, "fix", ["polish"]);

  expect(drainOrder([fix, polish, report, ledger])).toEqual({
    kind: "unorderable",
    problems: [
      { kind: "cycle", stories: [ledger, report] },
      { kind: "cycle", stories: [polish, fix] },
    ],
  });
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
