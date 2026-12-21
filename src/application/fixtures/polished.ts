import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { PolisherResult } from "../../domain/agents/polisher-result/polisher-result.ts";
import type { Disposition } from "../../domain/review/disposition/disposition.ts";

/** The polisher's agent call that answered so, with this many commits. */
export function polished(
  dispositions: readonly Disposition[],
  commits = 1,
): AgentCallOutcome<PolisherResult> {
  return { kind: "returned", result: { dispositions }, commits };
}
