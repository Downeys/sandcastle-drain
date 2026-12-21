import { expect, test } from "vitest";
import type { AgentCallOutcome } from "./agent-call-outcome.ts";
import { structuredCallProblem } from "./structured-call-problem.ts";

test.each<[string, AgentCallOutcome<null>, string]>([
  [
    "failed",
    { kind: "failed", reason: "claude-code exited with code 1" },
    "the security lens's agent call failed: claude-code exited with code 1",
  ],
  [
    "left its branch out of step",
    { kind: "out-of-step", reason: "it changed the sandbox's clone: a.ts" },
    "the security lens left its branch out of step: it changed the sandbox's clone: a.ts",
  ],
  [
    "gave no result block",
    {
      kind: "no-result",
      problem: { kind: "missing" },
      commits: 0,
      session: "lens-session",
    },
    "the security lens's reply has no <lens-result> block",
  ],
  [
    "gave a result that fails its schema",
    {
      kind: "no-result",
      problem: {
        kind: "fails-schema",
        detail: "✖ no answer for security-2",
        block: "{}",
      },
      commits: 0,
      session: "lens-session",
    },
    "the security lens's result doesn't match its schema: ✖ no answer for security-2",
  ],
])(
  "a lens's agent call that %s is a problem, in words for a person",
  (_, outcome, problem) => {
    expect(structuredCallProblem("security", "lens-result", outcome)).toBe(
      problem,
    );
  },
);

test("an agent call that returned its result is no problem", () => {
  expect(
    structuredCallProblem("polisher", "polisher-result", {
      kind: "returned",
      result: null,
      commits: 1,
    }),
  ).toBeUndefined();
});
