import type { AgentStep } from "../agent-step/agent-step.ts";
import type { AgentCallOutcome } from "./agent-call-outcome.ts";
import { agentCallProblem } from "./agent-call-problem.ts";
import { resultProblemText } from "./result-problem-text.ts";

/**
 * Why an agent step's last agent call, which ends with a structured result,
 * stops its story run or the feature review (ADR 0004), in words for a
 * person: it failed, ended early or left the host out of step, or it has no
 * structured result drain can use, after its result retries. `tag` is the
 * result's block, such as `polisher-result`. A call that returned its result
 * is no problem.
 */
export function structuredCallProblem(
  step: AgentStep,
  tag: string,
  call: AgentCallOutcome<unknown>,
): string | undefined {
  return (
    agentCallProblem(step, call) ??
    (call.kind === "no-result"
      ? resultProblemText(step, tag, call.problem)
      : undefined)
  );
}
