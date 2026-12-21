import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "vitest";
import { parseTagged } from "../../tagged-result/parse-tagged.ts";
import { IMPLEMENTER_RESULT_SCHEMA } from "./implementer-result-schema.ts";

const criterion = {
  criterion: "Each agent call appends one line to the ledger.",
  met: true,
  evidence: "ledger.test.ts passes.",
};

test("reads a done result, with its subject", () => {
  expect(
    parse({
      outcome: "done",
      criteria: [criterion],
      summary: "Each agent call appends a line.",
      subject: "Record every agent call",
    }),
  ).toStrictEqual({
    kind: "ok",
    value: {
      outcome: { kind: "done" },
      criteria: [criterion],
      summary: "Each agent call appends a line.",
      subject: "Record every agent call",
    },
  });
});

test("reads a result without a subject as having none", () => {
  expect(
    parse({ outcome: "done", criteria: [criterion], summary: "Done." }),
  ).toStrictEqual({
    kind: "ok",
    value: {
      outcome: { kind: "done" },
      criteria: [criterion],
      summary: "Done.",
    },
  });
});

test("reads a question for a person", () => {
  expect(
    parse({
      outcome: "needs-human",
      question: "Which file should the ledger go in?",
      criteria: [],
      summary: "Stopped before writing the ledger.",
    }),
  ).toStrictEqual({
    kind: "ok",
    value: {
      outcome: {
        kind: "needs-human",
        question: "Which file should the ledger go in?",
      },
      criteria: [],
      summary: "Stopped before writing the ledger.",
    },
  });
});

test("reads a split proposal, with the stories it suggests", () => {
  const stories = [
    { title: "Record agent calls", acceptanceCriteria: ["A line each."] },
    { title: "Record check runs", acceptanceCriteria: ["A line each."] },
  ];

  expect(
    parse({
      outcome: "split-proposed",
      stories,
      criteria: [],
      summary: "The story holds two.",
    }),
  ).toStrictEqual({
    kind: "ok",
    value: {
      outcome: { kind: "split-proposed", stories },
      criteria: [],
      summary: "The story holds two.",
    },
  });
});

test.each([
  [
    "a split into one story",
    {
      outcome: "split-proposed",
      stories: [{ title: "Record agent calls", acceptanceCriteria: ["A."] }],
      criteria: [],
      summary: "The story holds one.",
    },
  ],
  [
    "a criterion whose met isn't true or false",
    {
      outcome: "done",
      criteria: [{ ...criterion, met: "yes" }],
      summary: "Done.",
    },
  ],
  [
    "a done result without criteria",
    { outcome: "done", criteria: [], summary: "Done." },
  ],
  [
    "a question that's only spaces",
    { outcome: "needs-human", question: "  ", criteria: [], summary: "Hm." },
  ],
  [
    "a subject on two lines",
    {
      outcome: "done",
      criteria: [criterion],
      summary: "Done.",
      subject: "Record calls\n\nAnd more.",
    },
  ],
  [
    "an unknown outcome",
    { outcome: "finished", criteria: [criterion], summary: "Done." },
  ],
])("refuses %s", (_, result) => {
  expect(parse(result).kind).toBe("fails-schema");
});

test("reads every example result in the implementer's prompt", async () => {
  const prompt = await readFile(
    path.join(import.meta.dirname, "..", "prompts", "implementer.md"),
    "utf8",
  );
  const examples = [
    ...prompt.matchAll(/<implementer-result>[\s\S]*?<\/implementer-result>/g),
  ].map(([example]) => example);

  const results = examples.map((example) => parse(example));

  expect(results.map((result) => result.kind)).toEqual(["ok", "ok", "ok"]);
  expect(
    results.map((result) => result.kind === "ok" && result.value.outcome.kind),
  ).toEqual(["done", "needs-human", "split-proposed"]);
});

/** Reads an implementer's result, given as a JSON value or as its reply. */
function parse(result: unknown) {
  const reply =
    typeof result === "string"
      ? result
      : `<implementer-result>${JSON.stringify(result)}</implementer-result>`;
  return parseTagged(reply, "implementer-result", IMPLEMENTER_RESULT_SCHEMA);
}
