import { expect, test } from "vitest";
import type { Finding } from "../finding/finding.ts";
import { declinedFindings } from "./declined-findings.ts";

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

const CONVENTION: Finding = {
  ...DEFECT,
  id: "conventions-1",
  lens: "conventions",
  category: "convention",
  summary: "The ledger's writer isn't named for the glossary's term.",
};

const GAP: Finding = {
  ...DEFECT,
  id: "completeness-3",
  lens: "completeness",
  category: "test gap",
  summary: "No test covers a ledger line with no cost.",
};

test("the declined findings, whole, with their reasons, in the routed findings' order", () => {
  expect(
    declinedFindings(
      [CONVENTION, DEFECT, GAP],
      [
        {
          findingId: "completeness-3",
          outcome: "declined",
          reason: "The story's criteria don't ask for it.",
        },
        { findingId: "security-2", outcome: "fixed", reason: "Opened once." },
        {
          findingId: "conventions-1",
          outcome: "declined",
          reason: "The glossary has no term for it yet.",
        },
      ],
    ),
  ).toEqual([
    {
      finding: CONVENTION,
      reason: "The glossary has no term for it yet.",
    },
    { finding: GAP, reason: "The story's criteria don't ask for it." },
  ]);
});

test("none when the polisher fixed every finding", () => {
  expect(
    declinedFindings(
      [DEFECT],
      [{ findingId: "security-2", outcome: "fixed", reason: "Opened once." }],
    ),
  ).toEqual([]);
});

test("a declined disposition for a finding that wasn't routed is a bug", () => {
  expect(() =>
    declinedFindings(
      [DEFECT],
      [
        { findingId: "security-2", outcome: "fixed", reason: "Opened once." },
        { findingId: "security-9", outcome: "declined", reason: "Unknown." },
      ],
    ),
  ).toThrow("security-9");
});
