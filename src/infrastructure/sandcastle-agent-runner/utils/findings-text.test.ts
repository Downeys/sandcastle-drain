import { expect, test } from "vitest";
import type { Finding } from "../../../domain/review/finding/finding.ts";
import { findingsText } from "./findings-text.ts";

/** A finding with all a finding can have. */
const INJECTION: Finding = {
  id: "security-2",
  lens: "security",
  category: "security",
  summary: "The ledger's path comes from the story's id unchecked.",
  file: "src/ledger.ts",
  lines: "12-18",
  evidence: {
    source: "code",
    quote:
      "const file = path.join(root, story.id);\nappendFileSync(file, line);",
  },
  suggestedFix: "Check the id against the story id pattern.",
};

test("gives each finding with its id, lens, category, summary, place, evidence and suggested fix", () => {
  expect(findingsText([INJECTION])).toBe(
    [
      '<finding id="security-2">',
      "The security lens found a security problem: The ledger's path comes from the story's id unchecked.",
      "",
      "It's about `src/ledger.ts:12-18`.",
      "",
      "Its evidence, quoted from code:",
      "",
      "<evidence>",
      "const file = path.join(root, story.id);",
      "appendFileSync(file, line);",
      "</evidence>",
      "",
      "The lens suggests: Check the id against the story id pattern.",
      "</finding>",
    ].join("\n"),
  );
});

test("leaves out what a finding doesn't have, and gives a file without lines by its path", () => {
  expect(
    findingsText([
      {
        id: "completeness-1",
        lens: "completeness",
        category: "test gap",
        summary: "Nothing tests a story id with a slash.",
        evidence: {
          source: "acceptance criterion",
          quote: "Each agent call appends one line to the ledger.",
        },
        suggestedFix: "",
      },
      {
        id: "conventions-3",
        lens: "conventions",
        category: "convention",
        summary: "The ledger's writer isn't named for the glossary's term.",
        file: "src/ledger.ts",
        suggestedFix: "",
      },
    ]),
  ).toBe(
    [
      '<finding id="completeness-1">',
      "The completeness lens found a test gap: Nothing tests a story id with a slash.",
      "",
      "Its evidence, quoted from an acceptance criterion:",
      "",
      "<evidence>",
      "Each agent call appends one line to the ledger.",
      "</evidence>",
      "</finding>",
      "",
      '<finding id="conventions-3">',
      "The conventions lens found a convention problem: The ledger's writer isn't named for the glossary's term.",
      "",
      "It's about `src/ledger.ts`.",
      "</finding>",
    ].join("\n"),
  );
});

test.each<[Finding["category"], string]>([
  ["acceptance gap", "an acceptance gap"],
  ["defect", "a defect"],
  ["design", "a design problem"],
  ["accessibility", "an accessibility problem"],
  ["performance", "a performance problem"],
  ["suggestion", "a suggestion"],
])("names a %s finding as %s", (category, named) => {
  expect(findingsText([{ ...INJECTION, category }])).toContain(
    `The security lens found ${named}: `,
  );
});

test("gives the feature's description as its source", () => {
  expect(
    findingsText([
      {
        ...INJECTION,
        evidence: {
          source: "feature description",
          quote: "Keep count of tokens.",
        },
      },
    ]),
  ).toContain("Its evidence, quoted from the feature's description:");
});

test("gives check output as its source", () => {
  expect(
    findingsText([
      {
        ...INJECTION,
        evidence: { source: "check output", quote: "1 failed" },
      },
    ]),
  ).toContain("Its evidence, quoted from check output:");
});
