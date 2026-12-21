import { expect, test } from "vitest";
import type { Finding } from "../../../domain/review/finding/finding.ts";
import { parseTagged } from "../../tagged-result/parse-tagged.ts";
import { polisherResultSchemaFor } from "./polisher-result-schema-for.ts";

const DEFECT: Finding = {
  id: "security-2",
  lens: "security",
  category: "defect",
  summary: "The ledger's file is opened for every line.",
  file: "src/ledger.ts",
  lines: "12",
  evidence: { source: "code", quote: "appendFileSync(file, line)" },
  suggestedFix: "Open it once.",
};

const CONVENTION: Finding = {
  ...DEFECT,
  id: "conventions-1",
  lens: "conventions",
  category: "convention",
};

const fixed = (findingId: string) => ({
  findingId,
  outcome: "fixed",
  reason: "Opened the file once.",
});

const declined = (findingId: string) => ({
  findingId,
  outcome: "declined",
  reason: "It would add scope.",
});

test("reads dispositions that answer each routed finding once", () => {
  expect(
    parse(
      [CONVENTION, DEFECT],
      [declined("conventions-1"), fixed("security-2")],
    ),
  ).toStrictEqual({
    kind: "ok",
    value: {
      dispositions: [declined("conventions-1"), fixed("security-2")],
    },
  });
});

test.each([
  [
    "misses a routed finding",
    [fixed("security-2")],
    "✖ no disposition for conventions-1\n  → at dispositions",
  ],
  [
    "answers a finding twice",
    [fixed("security-2"), declined("conventions-1"), declined("security-2")],
    "✖ security-2 has 2 dispositions\n  → at dispositions",
  ],
  [
    "answers a finding that wasn't routed",
    [fixed("security-2"), declined("conventions-1"), fixed("security-9")],
    "✖ security-9 isn't a routed finding\n  → at dispositions",
  ],
  [
    "has two problems",
    [fixed("security-9")],
    [
      "✖ no disposition for conventions-1\n  → at dispositions",
      "✖ no disposition for security-2\n  → at dispositions",
      "✖ security-9 isn't a routed finding\n  → at dispositions",
    ].join("\n"),
  ],
])(
  "refuses a result that %s, in words for its result retry",
  (_, dispositions, detail) => {
    expect(parse([CONVENTION, DEFECT], dispositions)).toMatchObject({
      kind: "fails-schema",
      detail,
    });
  },
);

test("reads the subject it proposes for the commit of its fixes", () => {
  expect(
    parseTagged(
      `<polisher-result>${JSON.stringify({
        dispositions: [fixed("security-2")],
        subject: "fix(ledger): open the file once",
      })}</polisher-result>`,
      "polisher-result",
      polisherResultSchemaFor([DEFECT]),
    ),
  ).toStrictEqual({
    kind: "ok",
    value: {
      dispositions: [fixed("security-2")],
      subject: "fix(ledger): open the file once",
    },
  });
});

test.each([
  ["no dispositions", undefined, "→ at dispositions"],
  ["a disposition that isn't an object", [null], "→ at dispositions[0]"],
  [
    "a disposition with no finding's id",
    [{ outcome: "fixed", reason: "Opened the file once." }],
    "→ at dispositions[0].findingId",
  ],
  [
    "an outcome drain doesn't know",
    [fixed("security-2"), { ...declined("conventions-1"), outcome: "nope" }],
    "→ at dispositions[1].outcome",
  ],
])(
  "refuses a result with %s for its shape alone, since it checks the coverage only of a result of the right types",
  (_, dispositions, at) => {
    const parsed = parse([CONVENTION, DEFECT], dispositions);

    const detail = parsed.kind === "fails-schema" ? parsed.detail : "";
    expect(detail.split("\n")).toEqual([
      expect.stringMatching(/^✖ /u),
      `  ${at}`,
    ]);
  },
);

test("refuses a result with a blank reason for that and for its coverage at once", () => {
  expect(
    parse([CONVENTION, DEFECT], [{ ...fixed("security-2"), reason: " " }]),
  ).toMatchObject({
    kind: "fails-schema",
    detail: [
      "✖ no disposition for conventions-1\n  → at dispositions",
      "✖ Too small: expected string to have >=1 characters\n  → at dispositions[0].reason",
    ].join("\n"),
  });
});

/** Reads the polisher's result for these findings, given its dispositions. */
function parse(findings: readonly Finding[], dispositions: unknown) {
  return parseTagged(
    `<polisher-result>${JSON.stringify({ dispositions })}</polisher-result>`,
    "polisher-result",
    polisherResultSchemaFor(findings),
  );
}
