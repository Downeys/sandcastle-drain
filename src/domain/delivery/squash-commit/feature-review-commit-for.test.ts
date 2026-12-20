import { expect, test } from "vitest";
import type { Disposition } from "../../review/disposition/disposition.ts";
import type { Finding } from "../../review/finding/finding.ts";
import { featureReviewCommitFor } from "./feature-review-commit-for.ts";

const GAP = finding("completeness-1", "Nothing keeps count of tokens.");
const NAMING = finding("conventions-1", "The ledger's file has no name.");
const SECRET = finding("security-1", "The ledger logs the API key.");

test("takes the subject the polisher proposes, and lists each finding it fixed, in the findings' order", () => {
  const commit = featureReviewCommitFor({
    feature: "accounting",
    subject: "fix(accounting): keep count of tokens",
    findings: [GAP, NAMING, SECRET],
    dispositions: [
      fixed(SECRET),
      { findingId: NAMING.id, outcome: "declined", reason: "Out of scope." },
      fixed(GAP),
    ],
  });

  expect(commit).toEqual({
    kind: "feature-review",
    feature: "accounting",
    subject: "fix(accounting): keep count of tokens",
    summary: "- Nothing keeps count of tokens.\n- The ledger logs the API key.",
  });
});

test("takes a subject that names the feature review when the polisher proposes none", () => {
  const commit = featureReviewCommitFor({
    feature: "accounting",
    findings: [GAP],
    dispositions: [fixed(GAP)],
  });

  expect(commit.subject).toBe("Polish the feature review's findings");
});

test("puts a finding's summary that runs over several lines on one", () => {
  const commit = featureReviewCommitFor({
    feature: "accounting",
    findings: [finding("completeness-1", "Nothing keeps\n  count of tokens. ")],
    dispositions: [
      { findingId: "completeness-1", outcome: "fixed", reason: "" },
    ],
  });

  expect(commit.summary).toBe("- Nothing keeps count of tokens.");
});

test("has no summary when the polisher fixed nothing", () => {
  const commit = featureReviewCommitFor({
    feature: "accounting",
    findings: [GAP],
    dispositions: [
      { findingId: GAP.id, outcome: "declined", reason: "Out of scope." },
    ],
  });

  expect(commit.summary).toBe("");
});

function finding(id: string, summary: string): Finding {
  return {
    id,
    lens: "completeness",
    category: "acceptance gap",
    summary,
    suggestedFix: "",
  };
}

function fixed({ id }: Finding): Disposition {
  return { findingId: id, outcome: "fixed", reason: `Fixed ${id}.` };
}
