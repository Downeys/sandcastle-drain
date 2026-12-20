import { expect, test } from "vitest";
import { setupFailure } from "./setup-failure.ts";

test("gives the exit code and the setup's output on one line, without its blank lines or the spaces around each line", () => {
  expect(
    setupFailure(254, "  npm ERR! code ENOENT  \n\n\tnpm ERR! syscall open\n"),
  ).toBe(
    "its setup failed (exit 254): npm ERR! code ENOENT npm ERR! syscall open",
  );
});

test("keeps output of 300 characters whole", () => {
  expect(setupFailure(1, `${"a".repeat(300)}\n`)).toBe(
    `its setup failed (exit 1): ${"a".repeat(300)}`,
  );
});

test("cuts longer output to its last 300 characters, the first of them marking the cut", () => {
  expect(setupFailure(1, `${"a".repeat(10)}${"b".repeat(300)}\n`)).toBe(
    `its setup failed (exit 1): …${"b".repeat(299)}`,
  );
});

test("says when the setup printed nothing but blank lines", () => {
  expect(setupFailure(1, "\n  \n")).toBe(
    "its setup failed (exit 1), with no output",
  );
});
