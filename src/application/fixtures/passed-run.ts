import type { CheckRun } from "../../domain/checks/check-run/check-run.ts";
import { TESTS } from "./tests.ts";

/** A run of the full check `tests` that passed, the ledger sandbox's second. */
export const PASSED_RUN: CheckRun = {
  check: TESTS,
  tier: "full",
  startedAt: "2026-12-14T10:32:07.000Z",
  durationMs: 1_000,
  outcome: { kind: "passed" },
  output: "",
  log: "ledger/2-full-tests.log",
};
