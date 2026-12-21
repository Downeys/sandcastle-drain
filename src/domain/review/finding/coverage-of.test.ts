import { expect, test } from "vitest";
import { coverageOf } from "./coverage-of.ts";

test("answers that name each finding once, in any order, cover them", () => {
  expect(
    coverageOf(["security-1", "security-2"], ["security-2", "security-1"]),
  ).toEqual({ uncovered: [], unknown: [] });
});

test("no answers cover no findings", () => {
  expect(coverageOf([], [])).toEqual({ uncovered: [], unknown: [] });
});

test("gives each finding answered never or more than once, with its count, in the findings' order", () => {
  expect(
    coverageOf(
      ["security-1", "security-2", "security-3"],
      ["security-3", "security-1", "security-3"],
    ),
  ).toEqual({
    uncovered: [
      { id: "security-2", count: 0 },
      { id: "security-3", count: 2 },
    ],
    unknown: [],
  });
});

test("gives each answered id that names no finding once, in the answers' order", () => {
  expect(
    coverageOf(
      ["security-1"],
      ["security-9", "security-1", "security-4", "security-9"],
    ),
  ).toEqual({ uncovered: [], unknown: ["security-9", "security-4"] });
});
