import type { Check } from "../../domain/checks/check/check.ts";

/** A check named `lint`. */
export const LINT: Check = { name: "lint", command: "npm run lint" };
