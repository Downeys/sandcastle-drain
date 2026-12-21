import { expect, test } from "vitest";
import type { Finding } from "../finding/finding.ts";
import type { Disposition } from "./disposition.ts";
import { findingsWithDispositions } from "./findings-with-dispositions.ts";

const DEFECT: Finding = {
  id: "security-2",
  lens: "security",
  category: "defect",
  summary: "The ledger's file is opened for every line.",
  file: "src/ledger.ts",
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

const FIXED: Disposition = {
  findingId: "security-2",
  outcome: "fixed",
  reason: "Opened it once.",
};

const DECLINED: Disposition = {
  findingId: "conventions-1",
  outcome: "declined",
  reason: "The name is the library's.",
};

test("gives each finding with its disposition, in the findings' order", () => {
  expect(
    findingsWithDispositions([CONVENTION, DEFECT], [FIXED, DECLINED]),
  ).toEqual([
    { finding: CONVENTION, disposition: DECLINED },
    { finding: DEFECT, disposition: FIXED },
  ]);
});

test("throws for a finding with no disposition, which the polisher's result schema rules out", () => {
  expect(() => findingsWithDispositions([CONVENTION, DEFECT], [FIXED])).toThrow(
    "The polisher gave no disposition for conventions-1.",
  );
});

test("throws for a disposition of a finding that wasn't routed, which the polisher's result schema rules out", () => {
  expect(() => findingsWithDispositions([DEFECT], [FIXED, DECLINED])).toThrow(
    "The polisher answered conventions-1, which isn't a routed finding.",
  );
});
