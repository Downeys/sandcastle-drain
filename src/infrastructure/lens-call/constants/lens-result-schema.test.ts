import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "vitest";
import { parseTagged } from "../../tagged-result/parse-tagged.ts";
import { LENS_RESULT_SCHEMA } from "./lens-result-schema.ts";

const injection = {
  category: "security",
  summary: "The ledger's path comes from the story's id unchecked.",
  file: "src/ledger.ts",
  lines: "12-18",
  evidence: { source: "code", quote: "path.join(root, story.id)" },
  suggestedFix: "Check the id against the story id pattern.",
};

test("reads a finding with all a finding can have", () => {
  expect(parse({ findings: [injection], previous: [] })).toStrictEqual({
    kind: "ok",
    value: { findings: [injection], previous: [] },
  });
});

test("reads a finding without a file, lines, evidence or a suggested fix, and a result without previous", () => {
  expect(
    parse({
      findings: [
        {
          category: "test gap",
          summary: "Nothing tests a story id with a slash.",
          file: null,
          evidence: null,
        },
      ],
    }),
  ).toStrictEqual({
    kind: "ok",
    value: {
      findings: [
        {
          category: "test gap",
          summary: "Nothing tests a story id with a slash.",
          file: null,
          evidence: null,
        },
      ],
      previous: [],
    },
  });
});

test("drops an id, a lens and any other key the agent adds", () => {
  expect(
    parse({
      findings: [{ ...injection, id: "S1", lens: "conventions", severity: 3 }],
    }),
  ).toStrictEqual({
    kind: "ok",
    value: { findings: [injection], previous: [] },
  });
});

test("reads evidence quoted from the feature's description", () => {
  const evidence = {
    source: "feature description",
    quote: "Keep count of tokens.",
  };

  expect(parse({ findings: [{ ...injection, evidence }] })).toMatchObject({
    kind: "ok",
    value: { findings: [{ evidence }] },
  });
});

test("reads lines given as a number", () => {
  expect(parse({ findings: [{ ...injection, lines: 12 }] })).toMatchObject({
    kind: "ok",
    value: { findings: [{ lines: 12 }] },
  });
});

test.each([
  ["a category drain doesn't know", { ...injection, category: "nit" }],
  [
    "evidence from a source drain doesn't know",
    { ...injection, evidence: { source: "a hunch", quote: "It looks off." } },
  ],
  ["no summary", { ...injection, summary: undefined }],
])("refuses a finding with %s", (_, finding) => {
  expect(parse({ findings: [finding] })).toMatchObject({
    kind: "fails-schema",
  });
});

test.each(["lens", "feature-review-lens"])(
  "reads the example result in the %s prompt",
  async (template) => {
    const prompt = await readFile(
      path.join(import.meta.dirname, "..", "prompts", `${template}.md`),
      "utf8",
    );
    const examples = [
      ...prompt.matchAll(/<lens-result>[\s\S]*?<\/lens-result>/g),
    ].map(([example]) => example);

    const results = examples.map((example) => parse(example));

    expect(results).toMatchObject([
      { kind: "ok", value: { findings: [{ category: "defect" }] } },
    ]);
  },
);

/** Reads a lens's result, given as a JSON value or as its reply. */
function parse(result: unknown) {
  const reply =
    typeof result === "string"
      ? result
      : `<lens-result>${JSON.stringify(result)}</lens-result>`;
  return parseTagged(reply, "lens-result", LENS_RESULT_SCHEMA);
}
