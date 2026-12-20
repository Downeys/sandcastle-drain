import { describe, expect, test } from "vitest";
import type { CheckRun } from "../check-run/check-run.ts";
import { failureFingerprintOf } from "./failure-fingerprint-of.ts";

test("there's no fingerprint when every check passed, or none ran", () => {
  expect(failureFingerprintOf([passed("types"), passed("tests")])).toBe(
    undefined,
  );
  expect(failureFingerprintOf([])).toBe(undefined);
});

test("names each failing check, in the order the checks ran, with its exit code and the lines that report a failure", () => {
  const runs = [
    failed("types", 2, "src/a.ts(3,1): error TS2304: Cannot find name 'x'."),
    passed("lint"),
    failed(
      "tests",
      1,
      [
        " RUN  v5.1.2 /work",
        "",
        " ❯ src/a.test.ts (2 tests | 1 failed)",
        "   × adds two numbers",
        "   ✓ subtracts",
        "AssertionError: expected 3 to be 4",
        "",
      ].join("\n"),
    ),
  ];

  expect(failureFingerprintOf(runs)).toEqual([
    {
      check: "types",
      exitCode: 2,
      failures: ["src/a.ts(3,1): error TS2304: Cannot find name 'x'."],
    },
    {
      check: "tests",
      exitCode: 1,
      failures: [
        "AssertionError: expected 3 to be 4",
        "× adds two numbers",
        "❯ src/a.test.ts (2 tests | 1 failed)",
      ],
    },
  ]);
});

test.each([
  ["error", "Error: boom"],
  ["errors", "Found 2 errors."],
  ["an error's name", "TypeError: x is not a function"],
  ["an exception's name", "java.lang.IllegalStateException: closed"],
  ["fail", "FAIL src/a.test.ts"],
  ["failed", "1 test failed"],
  ["failure", "Failure in adds"],
  ["failures", "There were 2 failures"],
  ["failing", "1 failing"],
  ["exception", "Unhandled exception"],
  ["assert", "assert.equal(a, b)"],
  ["assertion", "Assertion failed"],
  ["expected", "Expected: 4"],
  ["panic", "thread 'main' panicked at src/main.rs:2:5"],
  ["✖", "✖ adds two numbers"],
  ["✗", "✗ adds two numbers"],
  ["×", "× adds two numbers"],
  ["❌", "❌ adds two numbers"],
])("a line with %s reports a failure", (_, line) => {
  const output = `Building\n${line}\nDone`;

  expect(failureFingerprintOf([failed("tests", 1, output)])).toEqual([
    { check: "tests", exitCode: 1, failures: [line] },
  ]);
});

test("keeps every non-empty line of a failing check whose output reports no failure, sorted and each once", () => {
  const output =
    "Compiling a\n\nCompiling b\nCompiling a\n   \nexit status 3\n";

  expect(failureFingerprintOf([failed("build", 3, output)])).toEqual([
    {
      check: "build",
      exitCode: 3,
      failures: ["Compiling a", "Compiling b", "exit status 3"],
    },
  ]);
});

test("sorts a check's failure lines, and keeps each once, so their order in the output doesn't count", () => {
  const output = "FAIL b.test.ts\nFAIL a.test.ts\nFAIL b.test.ts\n";

  expect(failureFingerprintOf([failed("tests", 1, output)])).toEqual([
    {
      check: "tests",
      exitCode: 1,
      failures: ["FAIL a.test.ts", "FAIL b.test.ts"],
    },
  ]);
});

describe("masks what varies from run to run", () => {
  test.each([
    ["milliseconds", "FAIL adds (12 ms)", "FAIL adds (<time>)"],
    ["milliseconds without a space", "✖ adds 12ms", "✖ adds <time>"],
    ["microseconds", "FAIL adds 850µs", "FAIL adds <time>"],
    ["seconds", "error: timed out after 5.2s", "error: timed out after <time>"],
    ["seconds in words", "Error: 3 seconds passed", "Error: <time> passed"],
    ["minutes and seconds", "failed after 1m 2s", "failed after <time> <time>"],
    [
      "a test runner's durations",
      "Error Duration 1.23s (transform 20ms, tests 4.1 s)",
      "Error Duration <time> (transform <time>, tests <time>)",
    ],
    ["hours", "FAIL ran for 2 hours", "FAIL ran for <time>"],
    ["a clock time", "FAIL [12:03:44] build", "FAIL [<time>] build"],
    [
      "a clock time with a fraction",
      "12:03:44.123 error: refused",
      "<time> error: refused",
    ],
    [
      "an ISO time",
      "2026-12-16T07:03:22.123Z ERROR refused",
      "<time> ERROR refused",
    ],
    [
      "an ISO time with an offset",
      "2026-12-16 07:03:22+01:00 ERROR refused",
      "<time> ERROR refused",
    ],
    [
      "a folder in /tmp",
      "Error: ENOENT: /tmp/vitest-a1b2/src/a.ts",
      "Error: ENOENT: <tmp>/src/a.ts",
    ],
    [
      "a folder in macOS's /private/tmp",
      "Error: ENOENT: /private/tmp/vitest-a1b2/a.ts",
      "Error: ENOENT: <tmp>/a.ts",
    ],
    [
      "a folder in macOS's temp folder",
      "Error: ENOENT: /var/folders/x7/k2j3h4/T/drain-a1b2/a.ts",
      "Error: ENOENT: <tmp>/a.ts",
    ],
    [
      "a folder in macOS's temp folder, through /private",
      "Error: ENOENT: /private/var/folders/x7/k2j3h4/T/drain-a1b2/a.ts",
      "Error: ENOENT: <tmp>/a.ts",
    ],
    [
      "a folder in Windows' temp folder",
      String.raw`Error: ENOENT: C:\Users\downe\AppData\Local\Temp\drain-a1b2\a.ts`,
      String.raw`Error: ENOENT: <tmp>\a.ts`,
    ],
    [
      "a folder in Windows' temp folder, with forward slashes",
      "Error: ENOENT: C:/Users/downe/AppData/Local/Temp/drain-a1b2/a.ts",
      "Error: ENOENT: <tmp>/a.ts",
    ],
    [
      "a folder in Windows' temp folder, as Git for Windows writes it",
      "Error: ENOENT: /c/Users/downe/AppData/Local/Temp/drain-a1b2/a.ts",
      "Error: ENOENT: <tmp>/a.ts",
    ],
    [
      "a folder in Windows' own temp folder",
      String.raw`Error: ENOENT: C:\Windows\Temp\drain-a1b2\a.ts`,
      String.raw`Error: ENOENT: <tmp>\a.ts`,
    ],
    ["runs of spaces", "  FAIL   adds \t two  ", "FAIL adds two"],
  ])("%s", (_, line, masked) => {
    expect(failureFingerprintOf([failed("tests", 1, line)])).toEqual([
      { check: "tests", exitCode: 1, failures: [masked] },
    ]);
  });

  test("but keeps a file's line and column", () => {
    expect(
      failureFingerprintOf([failed("tests", 1, "FAIL src/a.ts:12:34 adds")]),
    ).toEqual([
      { check: "tests", exitCode: 1, failures: ["FAIL src/a.ts:12:34 adds"] },
    ]);
  });
});

test("gives two runs that differ only in timings, durations and temp paths the same fingerprint", () => {
  const first = failureFingerprintOf([
    failed(
      "tests",
      1,
      [
        " RUN  v5.1.2 /tmp/vitest-a1b2",
        " FAIL  src/ledger.test.ts > appends a line (120ms)",
        "AssertionError: expected '' to be 'one line' at /tmp/vitest-a1b2/src/ledger.test.ts:12:34",
        "   Start at  07:03:22",
        "   Duration  1.2s",
      ].join("\n"),
    ),
  ]);
  const second = failureFingerprintOf([
    failed(
      "tests",
      1,
      [
        " RUN  v5.1.2 /var/folders/x7/k2j3h4/T/vitest-c3d4",
        " FAIL  src/ledger.test.ts > appends a line (870ms)",
        "AssertionError: expected '' to be 'one line' at /var/folders/x7/k2j3h4/T/vitest-c3d4/src/ledger.test.ts:12:34",
        "   Start at  09:41:07",
        "   Duration  8.7s",
      ].join("\n"),
    ),
  ]);

  expect(second).toEqual(first);
  expect(first).toEqual([
    {
      check: "tests",
      exitCode: 1,
      failures: [
        "AssertionError: expected '' to be 'one line' at <tmp>/src/ledger.test.ts:12:34",
        "FAIL src/ledger.test.ts > appends a line (<time>)",
      ],
    },
  ]);
});

test.each([
  [
    "another exit code",
    failed("tests", 1, "FAIL adds"),
    failed("tests", 2, "FAIL adds"),
  ],
  [
    "a test fixed, and another still failing",
    failed("tests", 1, "FAIL adds\nFAIL subtracts"),
    failed("tests", 1, "FAIL subtracts"),
  ],
  [
    "a new failure",
    failed("tests", 1, "FAIL adds"),
    failed("tests", 1, "FAIL adds\nFAIL divides"),
  ],
  [
    "another line of a file",
    failed("tests", 1, "FAIL src/a.ts:12:34"),
    failed("tests", 1, "FAIL src/a.ts:13:34"),
  ],
])("gives a new fingerprint for %s", (_, before, after) => {
  expect(failureFingerprintOf([after])).not.toEqual(
    failureFingerprintOf([before]),
  );
});

test("gives a new fingerprint when another check fails too", () => {
  const tests = failed("tests", 1, "FAIL adds");

  expect(
    failureFingerprintOf([failed("types", 2, "error TS2304"), tests]),
  ).not.toEqual(failureFingerprintOf([passed("types"), tests]));
});

/** A full check's run that passed. */
function passed(name: string): CheckRun {
  return run(name, { kind: "passed" }, "");
}

/** A full check's run that exited with this code and output. */
function failed(name: string, exitCode: number, output: string): CheckRun {
  return run(name, { kind: "failed", exitCode }, output);
}

function run(
  name: string,
  outcome: CheckRun["outcome"],
  output: string,
): CheckRun {
  return {
    check: { name, command: `npm run ${name}` },
    tier: "full",
    startedAt: "2026-12-16T07:03:22.000Z",
    durationMs: 1_000,
    outcome,
    output,
    log: `ledger/2-full-${name}.log`,
  };
}
