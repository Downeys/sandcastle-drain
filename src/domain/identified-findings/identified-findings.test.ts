import { expect, test } from "vitest";
import type { ReportedFinding } from "../finding/types/reported-finding.ts";
import { identifiedFindings } from "./identified-findings.ts";

const DEFECT: ReportedFinding = {
  category: "defect",
  summary: "The ledger's file is opened for every line.",
  file: "src/ledger.ts",
  lines: "12",
  evidence: { source: "code", quote: "appendFileSync(file, line)" },
  suggestedFix: "Open it once.",
};

const GAP: ReportedFinding = {
  category: "acceptance gap",
  summary: "Nothing sums the ledger's lines.",
  evidence: {
    source: "acceptance criterion",
    quote: "The report sums up the ledger's lines per story.",
  },
  suggestedFix: "",
};

test("gives each finding of a lens's the lens, and an id of the lens's name and its number, counting from 1 in the order the lens reported them", () => {
  expect(identifiedFindings("security", [DEFECT, GAP], { from: 1 })).toEqual([
    { id: "security-1", lens: "security", ...DEFECT },
    { id: "security-2", lens: "security", ...GAP },
  ]);
});

test("counts on from a later number, as a later round's findings do", () => {
  expect(
    identifiedFindings("ui-ux", [GAP], { from: 4 }).map(({ id }) => id),
  ).toEqual(["ui-ux-4"]);
});

test("a lens that reported nothing has no findings", () => {
  expect(identifiedFindings("conventions", [], { from: 1 })).toEqual([]);
});
