import { expect, test } from "vitest";
import type { Disposition } from "../disposition/disposition.ts";
import type { Finding } from "../finding/finding.ts";
import type { Lens } from "../../agents/lens/lens.ts";
import { earlierFindings } from "./earlier-findings.ts";

const SECURITY_2 = finding("security", 2);
const CONVENTIONS_1 = finding("conventions", 1);
const SECURITY_4 = finding("security", 4);

const FIXED_2: Disposition = {
  findingId: "security-2",
  outcome: "fixed",
  reason: "Opened the file once.",
};
const DECLINED_1: Disposition = {
  findingId: "conventions-1",
  outcome: "declined",
  reason: "It would add scope.",
};
const DECLINED_4: Disposition = {
  findingId: "security-4",
  outcome: "declined",
  reason: "The story didn't touch it.",
};

test("gives a lens's findings that went to the polisher, each with its disposition, in their order", () => {
  expect(
    earlierFindings(
      "security",
      [SECURITY_2, CONVENTIONS_1, SECURITY_4],
      [DECLINED_4, DECLINED_1, FIXED_2],
    ),
  ).toEqual([
    { finding: SECURITY_2, disposition: FIXED_2 },
    { finding: SECURITY_4, disposition: DECLINED_4 },
  ]);
});

test("gives none for a lens none of whose findings went to the polisher", () => {
  expect(
    earlierFindings(
      "completeness",
      [SECURITY_2, CONVENTIONS_1],
      [FIXED_2, DECLINED_1],
    ),
  ).toEqual([]);
});

test("throws for a finding with no disposition, which the polisher's result schema rules out", () => {
  expect(() =>
    earlierFindings("security", [SECURITY_2, SECURITY_4], [FIXED_2]),
  ).toThrow("The polisher gave no disposition for security-4.");
});

/** A lens's finding, numbered as drain numbers them. */
function finding(lens: Lens, number: number): Finding {
  return {
    id: `${lens}-${number}`,
    lens,
    category: "defect",
    summary: "The ledger's file is opened for every line.",
    file: "src/ledger.ts",
    evidence: { source: "code", quote: "appendFileSync(file, line)" },
    suggestedFix: "Open it once.",
  };
}
