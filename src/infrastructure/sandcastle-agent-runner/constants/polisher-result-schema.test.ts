import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "vitest";
import { parseTagged } from "../utils/parse-tagged.ts";
import { POLISHER_RESULT_SCHEMA } from "./polisher-result-schema.ts";

const fixed = {
  findingId: "security-2",
  outcome: "fixed",
  reason: "The ledger's path is checked against the story id pattern.",
};

const declined = {
  findingId: "conventions-1",
  outcome: "declined",
  reason: "Renaming the writer would change files outside the story.",
};

test("reads a fixed and a declined disposition", () => {
  expect(parse({ dispositions: [fixed, declined] })).toStrictEqual({
    kind: "ok",
    value: { dispositions: [fixed, declined] },
  });
});

test("drops a key the agent adds, such as a subject", () => {
  expect(
    parse({
      dispositions: [{ ...fixed, commit: "abc1234" }],
      subject: "Polish the ledger",
    }),
  ).toStrictEqual({ kind: "ok", value: { dispositions: [fixed] } });
});

test.each([
  ["a fixed disposition with a blank reason", { ...fixed, reason: "  " }],
  ["a declined disposition with no reason", { ...declined, reason: "" }],
  ["an outcome drain doesn't know", { ...declined, outcome: "wontfix" }],
  ["no finding's id", { ...fixed, findingId: undefined }],
])("refuses %s", (_, disposition) => {
  expect(parse({ dispositions: [disposition] })).toMatchObject({
    kind: "fails-schema",
  });
});

test("refuses a result with no dispositions", () => {
  expect(parse({})).toMatchObject({ kind: "fails-schema" });
});

test("reads the example result in the polisher's prompt", async () => {
  const prompt = await readFile(
    path.join(import.meta.dirname, "..", "prompts", "polisher.md"),
    "utf8",
  );
  const examples = [
    ...prompt.matchAll(/<polisher-result>[\s\S]*?<\/polisher-result>/g),
  ].map(([example]) => example);

  const results = examples.map((example) => parse(example));

  expect(results).toMatchObject([
    {
      kind: "ok",
      value: {
        dispositions: [{ outcome: "fixed" }, { outcome: "declined" }],
      },
    },
  ]);
});

/** Reads the polisher's result, given as a JSON value or as its reply. */
function parse(result: unknown) {
  const reply =
    typeof result === "string"
      ? result
      : `<polisher-result>${JSON.stringify(result)}</polisher-result>`;
  return parseTagged(reply, "polisher-result", POLISHER_RESULT_SCHEMA);
}
