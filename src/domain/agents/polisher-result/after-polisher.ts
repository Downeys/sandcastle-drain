import { agentCallProblem } from "../agent-call-outcome/agent-call-problem.ts";
import type { AgentCallOutcome } from "../agent-call-outcome/agent-call-outcome.ts";
import type { PolisherResult } from "./polisher-result.ts";
import { resultProblemText } from "../agent-call-outcome/result-problem-text.ts";
import type { NeedsHuman } from "../../drains/needs-human/needs-human.ts";

/**
 * What a story run or the feature review does once its polisher has returned
 * (ADR 0004, ADR 0005): the fix loop runs again after a polish, and a
 * polisher that had a problem needs a human.
 *
 * A polisher that says it fixed a finding while no commit of its step
 * reached its branch needs a human, as an implementer that says it's
 * done with none does. `call` is the step's last agent call, after its
 * result retries, and its `commits` are those of all the step's agent calls.
 */
export function afterPolisher(
  call: AgentCallOutcome<PolisherResult>,
): { readonly kind: "polished" } | NeedsHuman {
  const problem =
    agentCallProblem("polisher", call) ??
    (call.kind === "no-result"
      ? resultProblemText("polisher", "polisher-result", call.problem)
      : undefined);
  if (problem !== undefined) return { kind: "needs-human", reason: problem };
  if (call.kind !== "returned") {
    throw new Error(`agentCallProblem passed over a call that ${call.kind}.`);
  }
  const fixed = call.result.dispositions.filter(
    ({ outcome }) => outcome === "fixed",
  ).length;
  if (fixed > 0 && call.commits === 0) {
    const findings = fixed === 1 ? "1 finding" : `${fixed} findings`;
    return {
      kind: "needs-human",
      reason: `the polisher said it fixed ${findings}, but no commit reached its branch`,
    };
  }
  return { kind: "polished" };
}
