import type { AgentCallOutcome } from "./agent-call-outcome.ts";
import type { AgentStep } from "../agent-step/agent-step.ts";
import { stepName } from "../agent-step/step-name.ts";

/**
 * Why a step's agent call stops its story run or the feature review, if it
 * failed, ended early, hit the subscription limit or left the host out of
 * step (ADR 0004), in words for a person. A call that returned, or gave no
 * result, is no problem of this kind.
 *
 * A lens's work must never reach the branch it reviews, so a lens out of
 * step is told apart from an implementer, a fixer or a polisher whose work
 * didn't all reach the host.
 */
export function agentCallProblem(
  step: AgentStep,
  outcome: AgentCallOutcome<unknown>,
): string | undefined {
  const name = stepName(step);
  switch (outcome.kind) {
    case "failed":
      return `the ${name}'s agent call failed: ${outcome.reason}`;
    case "ended-early":
      return `the ${name}'s agent call ended early (${outcome.terminalReason})${whyEndedEarly(outcome)}`;
    case "rate-limited":
      return `the ${name}'s agent call hit the subscription limit`;
    case "out-of-step":
      return step === "implementer" || step === "fixer" || step === "polisher"
        ? `the ${name}'s work isn't all on the host: ${outcome.reason}`
        : `the ${name} left its branch out of step: ${outcome.reason}`;
    case "returned":
    case "no-result":
      return undefined;
    default:
      throw new Error(
        `An agent call's outcome of an unknown kind: ${JSON.stringify(outcome satisfies never)}`,
      );
  }
}

/** What an early end's reason means for its step, after a colon. */
function whyEndedEarly({
  terminalReason,
  detail,
}: Extract<AgentCallOutcome<unknown>, { kind: "ended-early" }>): string {
  switch (terminalReason) {
    case "max_turns":
      return ": it reached its maxTurns limit";
    case "budget_exhausted":
      return ": it reached its maxBudgetUsd limit";
    case "rapid_refill_breaker":
      return ": its context refilled right after each compaction, so its compactAt may be too small for its tool output";
    default:
      return detail === undefined ? "" : `: ${detail}`;
  }
}
