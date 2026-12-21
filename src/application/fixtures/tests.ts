import type { Check } from "../../domain/checks/check/check.ts";

/** The full check `tests`, the fake config source's own. */
export const TESTS: Check = { name: "tests", command: "npm test" };
