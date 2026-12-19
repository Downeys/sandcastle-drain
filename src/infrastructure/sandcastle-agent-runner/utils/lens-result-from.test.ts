import { expect, test } from "vitest";
import { lensResultFrom } from "./lens-result-from.ts";

const COPY = "/home/agent/lenses/security";

test("gives each finding drain's id and the lens that ran, numbered from 1 in the lens's order", () => {
  expect(
    lensResultFrom(
      "security",
      {
        findings: [
          {
            category: "security",
            summary: "The ledger's path comes from the story's id unchecked.",
            file: "src/ledger.ts",
            lines: "12-18",
            evidence: { source: "code", quote: "path.join(root, story.id)" },
            suggestedFix: "Check the id.",
          },
          {
            category: "test gap",
            summary: "Nothing tests a story id with a slash.",
            file: null,
            lines: null,
            evidence: null,
            suggestedFix: null,
          },
        ],
        previous: [{ id: "security-1", resolved: true }],
      },
      COPY,
      { from: 1 },
    ),
  ).toStrictEqual({
    findings: [
      {
        id: "security-1",
        lens: "security",
        category: "security",
        summary: "The ledger's path comes from the story's id unchecked.",
        file: "src/ledger.ts",
        lines: "12-18",
        evidence: { source: "code", quote: "path.join(root, story.id)" },
        suggestedFix: "Check the id.",
      },
      {
        id: "security-2",
        lens: "security",
        category: "test gap",
        summary: "Nothing tests a story id with a slash.",
        suggestedFix: "",
      },
    ],
    previous: [{ id: "security-1", resolved: true }],
  });
});

test("numbers the findings on from the lens's first number in its round", () => {
  const { findings } = lensResultFrom(
    "security",
    {
      findings: [
        { category: "defect", summary: "Wrong." },
        { category: "test gap", summary: "Untested." },
      ],
      previous: [],
    },
    COPY,
    { from: 3 },
  );

  expect(findings.map(({ id }) => id)).toEqual(["security-3", "security-4"]);
});

test.each([
  ["a path from the repo's root", "src/ledger.ts"],
  ["a path in the lens copy", `${COPY}/src/ledger.ts`],
  ["a path that starts with ./", "./src/ledger.ts"],
  ["a path with backslashes", String.raw`src\ledger.ts`],
  [
    "a path in the lens copy with backslashes",
    String.raw`\home\agent\lenses\security\src\ledger.ts`,
  ],
])("gives a finding's file from the repo's root, with /, for %s", (_, file) => {
  const [finding] = lensResultFrom(
    "security",
    {
      findings: [{ category: "defect", summary: "Wrong.", file }],
      previous: [],
    },
    COPY,
    { from: 1 },
  ).findings;

  expect(finding?.file).toBe("src/ledger.ts");
});

test("gives lines given as a number as text", () => {
  const [finding] = lensResultFrom(
    "security",
    {
      findings: [{ category: "defect", summary: "Wrong.", lines: 12 }],
      previous: [],
    },
    COPY,
    { from: 1 },
  ).findings;

  expect(finding?.lines).toBe("12");
});
