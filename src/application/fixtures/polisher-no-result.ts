import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { PolisherResult } from "../../domain/agents/polisher-result/polisher-result.ts";

/** The ledger story's polisher's agent call with no `<polisher-result>` block. */
export function polisherNoResult(): Extract<
  AgentCallOutcome<PolisherResult>,
  { kind: "no-result" }
> {
  return {
    kind: "no-result",
    problem: { kind: "missing" },
    commits: 0,
    session: "polisher-session-ledger",
  };
}
