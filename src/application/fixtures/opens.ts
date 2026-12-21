import type { AgentCall } from "../../domain/agents/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../domain/agents/implementer-result/implementer-result.ts";
import type { AgentStep } from "../../domain/agents/agent-step/agent-step.ts";

/**
 * A story's sandbox, as the fake agent runner takes it, that opens, and whose
 * implementer ends this way, after `whileRunning` runs, as it runs during each
 * of its implementer's, fixer's and polisher's agent calls.
 */
export function opens(
  implementer:
    AgentCall<ImplementerResult> | AgentCallOutcome<ImplementerResult> | Error,
  whileRunning?: (step: AgentStep) => void,
) {
  return {
    kind: "opens",
    implementer,
    ...(whileRunning === undefined ? {} : { whileRunning }),
  } as const;
}
