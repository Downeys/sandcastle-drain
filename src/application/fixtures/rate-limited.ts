import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import { FIVE_HOUR_LIMIT } from "./five-hour-limit.ts";
import { SESSION } from "./session.ts";

/**
 * An agent call that hit the subscription limit's five-hour window, after
 * this many commits, in this session.
 */
export function rateLimited(
  commits = 0,
  session = SESSION,
): Extract<AgentCallOutcome<never>, { kind: "rate-limited" }> {
  return { kind: "rate-limited", limit: FIVE_HOUR_LIMIT, commits, session };
}
