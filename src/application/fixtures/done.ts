import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../domain/agents/implementer-result/implementer-result.ts";

/** An implementer that is done, with one commit. */
export function done(
  summary: string,
  subject?: string,
): Extract<AgentCallOutcome<ImplementerResult>, { kind: "returned" }> {
  return {
    kind: "returned",
    result: {
      outcome: { kind: "done" },
      criteria: [],
      summary,
      ...(subject === undefined ? {} : { subject }),
    },
    commits: 1,
  };
}
