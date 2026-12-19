import { expect, test } from "vitest";
import type { Category } from "../category/category.ts";
import type { Finding } from "../finding/finding.ts";
import type { Evidence } from "../finding/types/evidence.ts";
import { triage } from "./triage.ts";

/** The story's changed files. */
const CHANGED = ["src/ledger.ts", "src/ledger.test.ts"];

test.each<[Category]>([
  ["acceptance gap"],
  ["defect"],
  ["security"],
  ["convention"],
  ["test gap"],
])("routes a finding of the category %s to the polisher", (category) => {
  const found = finding(1, category);

  expect(triage([found], CHANGED)).toEqual({
    polisher: [found],
    deferred: [],
    dropped: [],
  });
});

test.each<[Category]>([["accessibility"], ["performance"]])(
  "defers a finding of the category %s to a person",
  (category) => {
    const found = finding(1, category);

    expect(triage([found], CHANGED)).toEqual({
      polisher: [],
      deferred: [found],
      dropped: [],
    });
  },
);

test("drops a suggestion", () => {
  const found = finding(1, "suggestion");

  expect(triage([found], CHANGED)).toEqual({
    polisher: [],
    deferred: [],
    dropped: [{ finding: found, because: "suggestion" }],
  });
});

test("routes a design finding in one of the story's changed files to the polisher", () => {
  const found = finding(1, "design", { file: "src/ledger.test.ts" });

  expect(triage([found], CHANGED).polisher).toEqual([found]);
});

test.each([
  ["in a file the story didn't change", "src/report.ts"],
  ["in a folder that holds a changed file", "src"],
  ["that names no file", null],
])("defers a design finding %s to a person", (_, file) => {
  const found = finding(1, "design", { file });

  expect(triage([found], CHANGED).deferred).toEqual([found]);
});

test.each<[string, Category, Evidence | null]>([
  ["no evidence", "defect", null],
  [
    "evidence whose quote is blank",
    "security",
    { source: "code", quote: " \n " },
  ],
  ["no evidence, for a suggestion too", "suggestion", null],
])("drops a finding with %s", (_, category, evidence) => {
  const found = finding(1, category, { evidence });

  expect(triage([found], CHANGED)).toEqual({
    polisher: [],
    deferred: [],
    dropped: [{ finding: found, because: "no-evidence" }],
  });
});

test("keeps the findings' order in each route", () => {
  const findings = [
    finding(1, "defect"),
    finding(2, "performance"),
    finding(3, "suggestion"),
    finding(4, "convention"),
    finding(5, "accessibility"),
    finding(6, "suggestion"),
  ];

  const routed = triage(findings, CHANGED);

  expect({
    polisher: routed.polisher.map(({ id }) => id),
    deferred: routed.deferred.map(({ id }) => id),
    dropped: routed.dropped.map(({ finding: { id } }) => id),
  }).toEqual({
    polisher: ["security-1", "security-4"],
    deferred: ["security-2", "security-5"],
    dropped: ["security-3", "security-6"],
  });
});

/**
 * The security lens's `n`th finding, of this category, with quoted code in
 * a changed file unless the test names another file or evidence, or `null`
 * for none.
 */
function finding(
  n: number,
  category: Category,
  {
    file = "src/ledger.ts",
    evidence = { source: "code", quote: "appendFileSync(file, line)" },
  }: {
    readonly file?: string | null;
    readonly evidence?: Evidence | null;
  } = {},
): Finding {
  return {
    id: `security-${n}`,
    lens: "security",
    category,
    summary: `Finding ${n}.`,
    ...(file === null ? {} : { file, lines: "12-14" }),
    ...(evidence === null ? {} : { evidence }),
    suggestedFix: "",
  };
}
