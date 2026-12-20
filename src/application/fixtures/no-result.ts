import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { ResultProblem } from "../../domain/agents/agent-call-outcome/types/result-problem.ts";
import type { ImplementerResult } from "../../domain/agents/implementer-result/implementer-result.ts";
import { SESSION } from "./session.ts";

/** An agent call whose result drain can't use, with this many commits. */
export function noResult(
  problem: ResultProblem,
  commits = 1,
): Extract<AgentCallOutcome<ImplementerResult>, { kind: "no-result" }> {
  return { kind: "no-result", problem, commits, session: SESSION };
}
