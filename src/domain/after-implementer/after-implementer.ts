import type { AgentCallOutcome } from "../agent-call-outcome/agent-call-outcome.ts";
import type { ResultProblem } from "../agent-call-outcome/types/result-problem.ts";
import type { ImplementerResult } from "../implementer-result/implementer-result.ts";
import type { StoryRunOutcome } from "../story-run-outcome/story-run-outcome.ts";

/**
 * Whether a story is drained or needs a human once its implementer has
 * returned (ADR 0004). `done` with at least one commit drains the story.
 *
 * `call` is the step's last agent call, after its result retries, and its
 * `commits` are those of all the step's agent calls.
 */
export function afterImplementer(
  call: AgentCallOutcome<ImplementerResult>,
): StoryRunOutcome {
  if (call.kind === "failed") {
    return needsHuman(`the implementer's agent call failed: ${call.reason}`);
  }
  if (call.kind === "ended-early") {
    return needsHuman(
      `the implementer's agent call ended early (${call.terminalReason})${whyEndedEarly(call)}`,
    );
  }
  if (call.kind === "no-result") return needsHuman(problemText(call.problem));
  if (call.kind === "out-of-step") {
    return needsHuman(
      `the implementer's work isn't all on the host: ${call.reason}`,
    );
  }
  const { result, commits } = call;
  switch (result.outcome.kind) {
    case "done":
      if (commits === 0) {
        return needsHuman(
          "the implementer said it was done, but no commit reached its story branch",
        );
      }
      return {
        kind: "drained",
        summary: result.summary,
        ...(result.subject === undefined ? {} : { subject: result.subject }),
      };
    case "needs-human":
      return needsHuman(`the implementer asks: ${result.outcome.question}`);
    case "split-proposed": {
      const { stories } = result.outcome;
      const titles = stories.map((story) => story.title).join("; ");
      return needsHuman(
        `the implementer proposes splitting it into ${stories.length} stories (${titles}), which drain doesn't create`,
      );
    }
    default:
      throw new Error(
        `An implementer's outcome of an unknown kind: ${JSON.stringify(result.outcome satisfies never)}`,
      );
  }
}

function problemText(problem: ResultProblem): string {
  switch (problem.kind) {
    case "missing":
      return "the implementer's reply has no <implementer-result> block";
    case "invalid-json":
      return `the implementer's result isn't valid JSON: ${problem.detail}`;
    case "fails-schema":
      return `the implementer's result doesn't match its schema: ${problem.detail}`;
    default:
      throw new Error(
        `A result problem of an unknown kind: ${JSON.stringify(problem satisfies never)}`,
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

function needsHuman(reason: string): StoryRunOutcome {
  return { kind: "needs-human", reason };
}
