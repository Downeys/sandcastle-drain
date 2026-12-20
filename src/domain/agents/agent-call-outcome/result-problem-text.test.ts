import { expect, test } from "vitest";
import { resultProblemText } from "./result-problem-text.ts";

test("a missing result names the block the reply lacks", () => {
  expect(
    resultProblemText("implementer", "implementer-result", { kind: "missing" }),
  ).toBe("the implementer's reply has no <implementer-result> block");
});

test("a result that isn't JSON is put in the JSON parser's words", () => {
  expect(
    resultProblemText("polisher", "polisher-result", {
      kind: "invalid-json",
      detail:
        "Expected ',' or '}' after property value in JSON at position 14 (line 1 column 15)",
      block: '{ "fixed": [] "declined": [] }',
    }),
  ).toBe(
    "the polisher's result isn't valid JSON: Expected ',' or '}' after property value in JSON at position 14 (line 1 column 15)",
  );
});

test("a lens's result that fails its schema is put in zod's words, naming the lens", () => {
  expect(
    resultProblemText("security", "lens-result", {
      kind: "fails-schema",
      detail: "findings: Invalid input: expected array, received undefined",
      block: "{}",
    }),
  ).toBe(
    "the security lens's result doesn't match its schema: findings: Invalid input: expected array, received undefined",
  );
});
