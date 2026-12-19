import { expect, test } from "vitest";
import type { Disposition } from "../disposition/disposition.ts";
import type { Finding } from "../finding/finding.ts";
import type { EarlierFinding } from "../types/earlier-finding.ts";
import { reopenedFindings } from "./reopened-findings.ts";

test("a finding the polisher fixed that the lens reports unresolved is reopened", () => {
  const fixed = earlier("security-2", "fixed");

  expect(
    reopenedFindings([fixed], [{ id: "security-2", resolved: false }]),
  ).toEqual([fixed.finding]);
});

test("a finding the polisher declined stays declined, even when the lens reports it unresolved", () => {
  expect(
    reopenedFindings(
      [earlier("security-2", "declined")],
      [{ id: "security-2", resolved: false }],
    ),
  ).toEqual([]);
});

test.each<Disposition["outcome"]>(["fixed", "declined"])(
  "a %s finding the lens reports resolved isn't reopened",
  (outcome) => {
    expect(
      reopenedFindings(
        [earlier("security-2", outcome)],
        [{ id: "security-2", resolved: true }],
      ),
    ).toEqual([]);
  },
);

test("gives the reopened findings in the order of the earlier findings", () => {
  const first = earlier("security-2", "fixed");
  const second = earlier("security-5", "fixed");

  expect(
    reopenedFindings(
      [first, earlier("security-3", "fixed"), second],
      [
        { id: "security-5", resolved: false },
        { id: "security-3", resolved: true },
        { id: "security-2", resolved: false },
      ],
    ),
  ).toEqual([first.finding, second.finding]);
});

/** An earlier finding of the security lens, and what the polisher did. */
function earlier(id: string, outcome: Disposition["outcome"]): EarlierFinding {
  const finding: Finding = {
    id,
    lens: "security",
    category: "defect",
    summary: "The ledger's file is opened for every line.",
    file: "src/ledger.ts",
    evidence: { source: "code", quote: "appendFileSync(file, line)" },
    suggestedFix: "Open it once.",
  };
  return {
    finding,
    disposition: {
      findingId: id,
      outcome,
      reason: outcome === "fixed" ? "Opened it once." : "It would add scope.",
    },
  };
}
