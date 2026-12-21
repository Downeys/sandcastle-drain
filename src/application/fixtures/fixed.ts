import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";

/** A fixer's agent call that made a commit. */
export const FIXED: AgentCallOutcome<null> = {
  kind: "returned",
  result: null,
  commits: 1,
};
