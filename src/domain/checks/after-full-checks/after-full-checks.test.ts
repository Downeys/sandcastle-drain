import { expect, test } from "vitest";
import type { FailureFingerprint } from "../failure-fingerprint/failure-fingerprint.ts";
import { afterFullChecks } from "./after-full-checks.ts";

/** The tests failing on one assertion. */
const TESTS_FAIL: FailureFingerprint = [
  { check: "tests", exitCode: 1, failures: ["FAIL adds"] },
];

/** The tests failing on another. */
const OTHER_TEST_FAILS: FailureFingerprint = [
  { check: "tests", exitCode: 1, failures: ["FAIL subtracts"] },
];

/** The types and the tests failing. */
const BOTH_FAIL: FailureFingerprint = [
  { check: "types", exitCode: 2, failures: ["error TS2304"] },
  ...TESTS_FAIL,
];

test.each([
  ["right after the implementer", 0, undefined],
  ["after the fixer's first run", 1, TESTS_FAIL],
  ["after the fixer's last run", 5, TESTS_FAIL],
])(
  "the story is green when the full checks pass %s",
  (_, fixerRuns, previous) => {
    expect(
      afterFullChecks({
        fixerRuns,
        ...(previous === undefined ? {} : { previous }),
      }),
    ).toEqual({ kind: "green" });
  },
);

test("the fixer runs when the full checks fail right after the implementer", () => {
  expect(afterFullChecks({ fixerRuns: 0, latest: TESTS_FAIL })).toEqual({
    kind: "fix",
  });
});

test.each([
  ["fail another way", 1, TESTS_FAIL, OTHER_TEST_FAILS],
  ["fail in another check too", 2, TESTS_FAIL, BOTH_FAIL],
  ["fail in fewer checks", 3, BOTH_FAIL, TESTS_FAIL],
  [
    "fail with another exit code",
    4,
    TESTS_FAIL,
    [{ check: "tests", exitCode: 2, failures: ["FAIL adds"] }],
  ],
])(
  "the fixer runs again when the full checks %s than after its previous run, and it has run fewer than 5 times",
  (_, fixerRuns, previous, latest) => {
    expect(afterFullChecks({ fixerRuns, previous, latest })).toEqual({
      kind: "fix",
    });
  },
);

test("the story needs a human when the fixer's run left the full checks failing as they failed before it", () => {
  expect(
    afterFullChecks({
      fixerRuns: 2,
      previous: BOTH_FAIL,
      // Equal, but not the same object, as after a save and a read.
      latest: structuredClone(BOTH_FAIL),
    }),
  ).toEqual({
    kind: "needs-human",
    reason:
      "the fixer's run 2 left the full checks failing the same way: types and tests",
  });
});

test("the story needs a human when the full checks still fail after the fixer's 5 runs", () => {
  expect(
    afterFullChecks({
      fixerRuns: 5,
      previous: OTHER_TEST_FAILS,
      latest: BOTH_FAIL,
    }),
  ).toEqual({
    kind: "needs-human",
    reason:
      "the full checks still fail after the fixer's 5 runs: types and tests",
  });
});

test("a repeated failure after the fixer's last run is named as repeated", () => {
  expect(
    afterFullChecks({ fixerRuns: 5, previous: TESTS_FAIL, latest: TESTS_FAIL }),
  ).toEqual({
    kind: "needs-human",
    reason:
      "the fixer's run 5 left the full checks failing the same way: tests",
  });
});

test("names three failing checks in a list", () => {
  const latest: FailureFingerprint = [
    { check: "lint", exitCode: 1, failures: ["✖ 2 problems"] },
    ...BOTH_FAIL,
  ];

  expect(afterFullChecks({ fixerRuns: 5, latest })).toMatchObject({
    reason:
      "the full checks still fail after the fixer's 5 runs: lint, types and tests",
  });
});
