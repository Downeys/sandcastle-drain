import type { AgentCall } from "../../../domain/agents/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { ResultProblem } from "../../../domain/agents/agent-call-outcome/types/result-problem.ts";
import type { ResultRetry } from "../../contracts/agent-runner/types/result-retry.ts";
import { RESULT_RETRIES } from "../constants/result-retries.ts";

/**
 * Runs an agent call that ends with a structured result, then a result retry
 * (GLOSSARY.md) for each result that's missing or invalid, up to
 * `RESULT_RETRIES` of them (ADR 0004). `onCall` hears of each call as it
 * ends. Each retry resumes the session of the call before it, and `onRetry`
 * hears of it first. Returns the last call's outcome, with the commits of
 * all the calls, and the last call's session.
 */
export async function withResultRetries<R>(
  first: () => Promise<AgentCall<R>>,
  retry: (retry: ResultRetry) => Promise<AgentCall<R>>,
  {
    onCall,
    onRetry,
  }: {
    readonly onCall: (call: AgentCall<R>) => void;
    readonly onRetry: (retry: number, problem: ResultProblem) => void;
  },
): Promise<{
  readonly outcome: AgentCallOutcome<R>;
  readonly session?: string;
}> {
  let last = await first();
  onCall(last);
  let call = last.outcome;
  let commits = commitsOf(call);
  for (
    let number = 1;
    call.kind === "no-result" && number <= RESULT_RETRIES;
    number += 1
  ) {
    onRetry(number, call.problem);
    last = await retry({
      session: call.session,
      problem: call.problem,
      retriesLeft: RESULT_RETRIES - number,
    });
    onCall(last);
    call = last.outcome;
    commits += commitsOf(call);
  }
  return {
    outcome:
      call.kind === "returned" || call.kind === "no-result"
        ? { ...call, commits }
        : call,
    ...(last.session === undefined ? {} : { session: last.session }),
  };
}

/** The commits of an agent call that reached the story branch on the host. */
function commitsOf(call: AgentCallOutcome<unknown>): number {
  return call.kind === "returned" || call.kind === "no-result"
    ? call.commits
    : 0;
}
