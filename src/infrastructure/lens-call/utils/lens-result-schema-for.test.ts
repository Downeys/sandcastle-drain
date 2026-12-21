import { expect, test } from "vitest";
import type { EarlierFinding } from "../../../domain/review/earlier-finding/earlier-finding.ts";
import { lensResultSchemaFor } from "./lens-result-schema-for.ts";
import { parseTagged } from "../../tagged-result/parse-tagged.ts";

/** The security lens's finding the polisher fixed in the previous round. */
const FIXED: EarlierFinding = {
  finding: {
    id: "security-1",
    lens: "security",
    category: "security",
    summary: "The ledger's path comes from the story's id unchecked.",
    file: "src/ledger.ts",
    evidence: { source: "code", quote: "path.join(root, story.id)" },
    suggestedFix: "Check the id.",
  },
  disposition: {
    findingId: "security-1",
    outcome: "fixed",
    reason: "The id is checked.",
  },
};

/** Its finding the polisher declined. */
const DECLINED: EarlierFinding = {
  finding: { ...FIXED.finding, id: "security-2", category: "test gap" },
  disposition: {
    findingId: "security-2",
    outcome: "declined",
    reason: "The ids have no slashes.",
  },
};

test("reads a previous that answers each earlier finding once", () => {
  const previous = [
    { id: "security-2", resolved: false },
    { id: "security-1", resolved: true },
  ];

  expect(parse([FIXED, DECLINED], previous)).toStrictEqual({
    kind: "ok",
    value: { findings: [], previous },
  });
});

test("reads a missing previous as empty for a lens with no earlier findings", () => {
  expect(parse([], undefined)).toStrictEqual({
    kind: "ok",
    value: { findings: [], previous: [] },
  });
});

test.each([
  [
    "misses an earlier finding",
    [FIXED, DECLINED],
    [{ id: "security-1", resolved: true }],
    "✖ no answer for security-2\n  → at previous",
  ],
  [
    "answers an earlier finding twice",
    [FIXED],
    [
      { id: "security-1", resolved: true },
      { id: "security-1", resolved: false },
    ],
    "✖ security-1 is answered 2 times\n  → at previous",
  ],
  [
    "answers a finding that isn't an earlier one",
    [FIXED],
    [
      { id: "security-1", resolved: true },
      { id: "security-9", resolved: true },
    ],
    "✖ security-9 isn't one of its earlier findings\n  → at previous",
  ],
  [
    "answers anything when the lens has no earlier findings",
    [],
    [{ id: "security-1", resolved: true }],
    "✖ security-1 isn't one of its earlier findings\n  → at previous",
  ],
  [
    "has no previous when the lens has earlier findings",
    [FIXED],
    undefined,
    "✖ no answer for security-1\n  → at previous",
  ],
])(
  "refuses a result that %s, in words for its result retry",
  (_, earlier, previous, detail) => {
    expect(parse(earlier, previous)).toMatchObject({
      kind: "fails-schema",
      detail,
    });
  },
);

test("refuses a previous of the wrong shape for its shape alone", () => {
  const parsed = parse([FIXED], [{ id: "security-1" }]);

  const detail = parsed.kind === "fails-schema" ? parsed.detail : "";
  expect(detail.split("\n")).toEqual([
    expect.stringMatching(/^✖ /u),
    "  → at previous[0].resolved",
  ]);
});

/** Reads a lens's result with no findings, told of these earlier findings. */
function parse(earlier: readonly EarlierFinding[], previous: unknown) {
  return parseTagged(
    `<lens-result>${JSON.stringify({ findings: [], previous })}</lens-result>`,
    "lens-result",
    lensResultSchemaFor(earlier),
  );
}
