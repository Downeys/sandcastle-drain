import type { Step } from "../types/step.ts";

/**
 * A step as a sentence names it: `implementer`, `fixer`, `polisher`, or a
 * lens as `security lens`.
 */
export function stepName(step: Step): string {
  return step === "implementer" || step === "fixer" || step === "polisher"
    ? step
    : `${step} lens`;
}
