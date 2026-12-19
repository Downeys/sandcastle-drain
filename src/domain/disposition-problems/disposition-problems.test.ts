import { expect, test } from "vitest";
import type { Disposition } from "../disposition/disposition.ts";
import type { Finding } from "../finding/finding.ts";
import { dispositionProblems } from "./disposition-problems.ts";

/** A defect the security lens found, which triage routes to the polisher. */
const DEFECT: Finding = {
  id: "security-2",
  lens: "security",
  category: "defect",
  summary: "The ledger's file is opened for every line.",
  file: "src/ledger.ts",
  lines: "12",
  evidence: { source: "code", quote: "appendFileSync(file, line)" },
  suggestedFix: "Open it once.",
};

/** A convention the conventions lens found, which triage routes too. */
const CONVENTION: Finding = {
  ...DEFECT,
  id: "conventions-1",
  lens: "conventions",
  category: "convention",
  summary: "The ledger's writer isn't named for the glossary's term.",
};

function fixed(findingId: string): Disposition {
  return { findingId, outcome: "fixed", reason: "Opened the file once." };
}

function declined(findingId: string): Disposition {
  return { findingId, outcome: "declined", reason: "It would add scope." };
}

test.each<[string, Disposition[]]>([
  ["fixed", [fixed("conventions-1"), fixed("security-2")]],
  ["declined", [declined("conventions-1"), declined("security-2")]],
  [
    "answered in another order",
    [declined("security-2"), fixed("conventions-1")],
  ],
])(
  "dispositions that answer each routed finding once cover them, whether %s",
  (_, dispositions) => {
    expect(dispositionProblems(dispositions, [CONVENTION, DEFECT])).toEqual([]);
  },
);

test("a routed finding with no disposition is a problem", () => {
  expect(
    dispositionProblems([fixed("conventions-1")], [CONVENTION, DEFECT]),
  ).toEqual(["no disposition for security-2"]);
});

test("a routed finding with two dispositions is a problem", () => {
  expect(
    dispositionProblems(
      [fixed("security-2"), fixed("conventions-1"), declined("security-2")],
      [CONVENTION, DEFECT],
    ),
  ).toEqual(["security-2 has 2 dispositions"]);
});

test("a disposition for a finding that wasn't routed is a problem, once for each id", () => {
  expect(
    dispositionProblems(
      [
        fixed("security-2"),
        fixed("security-9"),
        fixed("defect-1"),
        declined("security-9"),
      ],
      [DEFECT],
    ),
  ).toEqual([
    "security-9 isn't a routed finding",
    "defect-1 isn't a routed finding",
  ]);
});

test("names every problem, the routed findings' first in their order, then the unknown ids", () => {
  expect(
    dispositionProblems(
      [fixed("security-7"), fixed("security-2"), declined("security-2")],
      [CONVENTION, DEFECT],
    ),
  ).toEqual([
    "no disposition for conventions-1",
    "security-2 has 2 dispositions",
    "security-7 isn't a routed finding",
  ]);
});
