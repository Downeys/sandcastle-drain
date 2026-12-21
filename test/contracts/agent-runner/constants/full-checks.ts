import type { Check } from "../../../../src/domain/checks/check/check.ts";

/** The full checks the ledger story's fixer is told of. */
export const FULL_CHECKS: readonly Check[] = [
  { name: "types", command: "npm run typecheck" },
  { name: "tests", command: "npm test" },
];
