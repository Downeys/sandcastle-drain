import { expect, test } from "vitest";
import * as z from "zod";
import { parseTagged } from "./parse-tagged.ts";

const schema = z.object({ answer: z.number(), unit: z.string() });

test("reads the JSON in the tagged block, checked against the schema", () => {
  const output =
    'Counted.\n\n<count-result>\n{"answer": 4, "unit": "calls"}\n</count-result>\n';

  expect(parseTagged(output, "count-result", schema)).toEqual({
    kind: "ok",
    value: { answer: 4, unit: "calls" },
  });
});

test("finds no result in output without the tag", () => {
  expect(parseTagged("I counted 4 calls.", "count-result", schema)).toEqual({
    kind: "missing",
  });
});

test("finds no result where the tag opens and never closes", () => {
  const output = '<count-result>\n{"answer": 4, "unit": "calls"}';

  expect(parseTagged(output, "count-result", schema)).toEqual({
    kind: "missing",
  });
});

test("reads the last of several blocks", () => {
  const output = [
    "First I thought:",
    '<count-result>{"answer": 3, "unit": "calls"}</count-result>',
    "Then I counted again:",
    '<count-result>{"answer": 4, "unit": "calls"}</count-result>',
    "That's the one.",
  ].join("\n");

  expect(parseTagged(output, "count-result", schema)).toEqual({
    kind: "ok",
    value: { answer: 4, unit: "calls" },
  });
});

test("reads the block, not a mention of its tag before it", () => {
  const output =
    'I end with a <count-result> block.\n<count-result>{"answer": 4, "unit": "calls"}</count-result>';

  expect(parseTagged(output, "count-result", schema)).toEqual({
    kind: "ok",
    value: { answer: 4, unit: "calls" },
  });
});

test.each(["```", "```json"])("unwraps a %s fence around the JSON", (fence) => {
  const output = `<count-result>\n${fence}\n{"answer": 4, "unit": "calls"}\n\`\`\`\n</count-result>`;

  expect(parseTagged(output, "count-result", schema)).toEqual({
    kind: "ok",
    value: { answer: 4, unit: "calls" },
  });
});

test("says why a result isn't valid JSON, and gives the block as the agent wrote it", () => {
  const output = '<count-result>\n{"answer": 4,}\n</count-result>';

  expect(parseTagged(output, "count-result", schema)).toEqual({
    kind: "invalid-json",
    detail:
      "Expected double-quoted property name in JSON at position 13 (line 1 column 14)",
    block: '\n{"answer": 4,}\n',
  });
});

test("names each field that doesn't match the schema, and gives the block as the agent wrote it", () => {
  const output =
    '<count-result>```json\n{"answer": "four"}\n```</count-result>';

  expect(parseTagged(output, "count-result", schema)).toEqual({
    kind: "fails-schema",
    detail:
      "✖ Invalid input: expected number, received string\n  → at answer\n" +
      "✖ Invalid input: expected string, received undefined\n  → at unit",
    block: '```json\n{"answer": "four"}\n```',
  });
});
