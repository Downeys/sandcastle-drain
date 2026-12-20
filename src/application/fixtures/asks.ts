import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../domain/agents/implementer-result/implementer-result.ts";

/** An implementer that asks a person a question. */
export function asks(question: string): AgentCallOutcome<ImplementerResult> {
  return {
    kind: "returned",
    result: {
      outcome: { kind: "needs-human", question },
      criteria: [],
      summary: "Stopped to ask.",
    },
    commits: 0,
  };
}
