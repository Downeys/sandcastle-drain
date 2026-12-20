import { expect, test } from "vitest";
import type { Finding } from "../finding/finding.ts";
import type { Lens } from "../../agents/lens/lens.ts";
import { reReview } from "./re-review.ts";

const ALL: readonly Lens[] = [
  "completeness",
  "conventions",
  "security",
  "ui-ux",
];

test.each<[string, readonly Lens[], readonly Lens[], unknown]>([
  [
    "conventions and security, and a lens with a finding the polisher got",
    ALL,
    ["completeness"],
    {
      kind: "re-review",
      round: 2,
      applying: ["completeness", "conventions", "security"],
      notApplicable: [{ lens: "ui-ux", because: "nothing-routed" }],
    },
  ],
  [
    "conventions and security alone, when the polisher got only their findings",
    ALL,
    ["security", "security"],
    {
      kind: "re-review",
      round: 2,
      applying: ["conventions", "security"],
      notApplicable: [
        { lens: "completeness", because: "nothing-routed" },
        { lens: "ui-ux", because: "nothing-routed" },
      ],
    },
  ],
  [
    "the UI/UX lens when the polisher got one of its findings, in the config's order",
    ["ui-ux", "security", "completeness", "conventions"],
    ["ui-ux"],
    {
      kind: "re-review",
      round: 2,
      applying: ["ui-ux", "security", "conventions"],
      notApplicable: [{ lens: "completeness", because: "nothing-routed" }],
    },
  ],
  [
    "conventions and security only when the config lists them",
    ["completeness", "ui-ux"],
    ["completeness"],
    {
      kind: "re-review",
      round: 2,
      applying: ["completeness"],
      notApplicable: [{ lens: "ui-ux", because: "nothing-routed" }],
    },
  ],
])(
  "after a story's first round, re-runs %s",
  (_, lenses, routedBy, expected) => {
    expect(
      reReview({
        lenses,
        previous: { round: 1, routed: routedBy.map(finding) },
      }),
    ).toEqual(expected);
  },
);

test("a story's second round is followed by its second re-review", () => {
  expect(
    reReview({
      lenses: ALL,
      previous: { round: 2, routed: [finding("completeness", 3)] },
    }),
  ).toEqual({
    kind: "re-review",
    round: 3,
    applying: ["completeness", "conventions", "security"],
    notApplicable: [{ lens: "ui-ux", because: "nothing-routed" }],
  });
});

test("a story's third round, its second re-review, ends the review whatever it sent to the polisher", () => {
  expect(
    reReview({
      lenses: ALL,
      previous: { round: 3, routed: [finding("completeness", 5)] },
    }),
  ).toEqual({ kind: "reviewed" });
});

test("ends the review when no lens would re-run", () => {
  expect(
    reReview({
      lenses: ["completeness", "ui-ux"],
      previous: { round: 1, routed: [] },
    }),
  ).toEqual({ kind: "reviewed" });
});

/** A finding of a lens's, numbered as drain numbers them. */
function finding(lens: Lens, index: number): Finding {
  return {
    id: `${lens}-${index + 1}`,
    lens,
    category: "defect",
    summary: "The ledger's file is opened for every line.",
    file: "src/ledger.ts",
    evidence: { source: "code", quote: "appendFileSync(file, line)" },
    suggestedFix: "Open it once.",
  };
}
