import type { AgentStep } from "./agent-step.ts";

/**
 * An agent step as a sentence names it: `implementer`, `fixer`, `polisher`, or a
 * lens as `security lens`.
 */
export function stepName(step: AgentStep): string {
  return step === "implementer" || step === "fixer" || step === "polisher"
    ? step
    : `${step} lens`;
}
