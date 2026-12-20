import type { Check } from "../../../domain/checks/check/check.ts";
import { checksText } from "./checks-text.ts";

/**
 * The fast checks for an agent that runs them while it works, or what to
 * run in their place when the repo names none.
 */
export function fastChecksText(checks: readonly Check[]): string {
  return checks.length === 0
    ? "This repository names no fast checks. Run the tests that cover your change."
    : checksText(checks);
}
