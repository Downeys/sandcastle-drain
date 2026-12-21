import type { CompletedStep } from "../../domain/drains/story-run/types/completed-step.ts";

/** The full checks' first round, as the fake config's `tests` passes. */
export const TESTS_PASS: Extract<CompletedStep, { step: "full-checks" }> = {
  step: "full-checks",
  round: 0,
  checks: [{ check: "tests", outcome: { kind: "passed" } }],
};
