import { expect, test } from "vitest";
import type { Finding } from "../finding/finding.ts";
import type { LensResult } from "../../agents/lens-result/lens-result.ts";
import type { EarlierFinding } from "./earlier-finding.ts";
import { previousProblems } from "./earlier-answer-problems.ts";

/** A convention the conventions lens found, which the polisher declined. */
const CONVENTION: EarlierFinding = {
  finding: {
    id: "conventions-3",
    lens: "conventions",
    category: "convention",
    summary: "The ledger's writer isn't named for the glossary's term.",
    file: "src/ledger.ts",
    evidence: { source: "code", quote: "function writeLog(" },
    suggestedFix: "Name it writeLedgerLine.",
  },
  disposition: {
    findingId: "conventions-3",
    outcome: "declined",
    reason: "The name is the library's.",
  },
};

/** Another of its findings, which the polisher fixed. */
const OTHER: EarlierFinding = {
  finding: { ...CONVENTION.finding, id: "conventions-4" } satisfies Finding,
  disposition: {
    findingId: "conventions-4",
    outcome: "fixed",
    reason: "Renamed it.",
  },
};

type Previous = LensResult["previous"];

test.each<[string, Previous]>([
  [
    "resolved",
    [
      { id: "conventions-3", resolved: true },
      { id: "conventions-4", resolved: true },
    ],
  ],
  [
    "unresolved",
    [
      { id: "conventions-3", resolved: false },
      { id: "conventions-4", resolved: false },
    ],
  ],
  [
    "answered in another order",
    [
      { id: "conventions-4", resolved: true },
      { id: "conventions-3", resolved: false },
    ],
  ],
])(
  "a previous that answers each earlier finding once covers them, whether %s",
  (_, previous) => {
    expect(previousProblems(previous, [CONVENTION, OTHER])).toEqual([]);
  },
);

test("an empty previous covers a lens with no earlier findings", () => {
  expect(previousProblems([], [])).toEqual([]);
});

test("an earlier finding with no answer is a problem", () => {
  expect(
    previousProblems(
      [{ id: "conventions-4", resolved: true }],
      [CONVENTION, OTHER],
    ),
  ).toEqual(["no answer for conventions-3"]);
});

test("an earlier finding answered twice is a problem", () => {
  expect(
    previousProblems(
      [
        { id: "conventions-3", resolved: true },
        { id: "conventions-4", resolved: true },
        { id: "conventions-3", resolved: false },
      ],
      [CONVENTION, OTHER],
    ),
  ).toEqual(["conventions-3 is answered 2 times"]);
});

test("an answer for an id that isn't one of the lens's earlier findings is a problem, once for each id", () => {
  expect(
    previousProblems(
      [
        { id: "conventions-3", resolved: true },
        { id: "conventions-4", resolved: true },
        { id: "security-9", resolved: true },
        { id: "conventions-1", resolved: false },
        { id: "security-9", resolved: false },
      ],
      [CONVENTION, OTHER],
    ),
  ).toEqual([
    "security-9 isn't one of its earlier findings",
    "conventions-1 isn't one of its earlier findings",
  ]);
});

test("any answer is a problem for a lens with no earlier findings, as in a story's first round", () => {
  expect(
    previousProblems([{ id: "conventions-1", resolved: true }], []),
  ).toEqual(["conventions-1 isn't one of its earlier findings"]);
});

test("names every problem, the earlier findings' first in their order, then the unknown ids", () => {
  expect(
    previousProblems(
      [
        { id: "conventions-9", resolved: true },
        { id: "conventions-4", resolved: true },
        { id: "conventions-4", resolved: true },
      ],
      [CONVENTION, OTHER],
    ),
  ).toEqual([
    "no answer for conventions-3",
    "conventions-4 is answered 2 times",
    "conventions-9 isn't one of its earlier findings",
  ]);
});
