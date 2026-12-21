import { agentCallProblem } from "../agent-call-outcome/agent-call-problem.ts";
import type { AgentCallOutcome } from "../agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "./implementer-result.ts";
import type { StoryRunOutcome } from "../../drains/story-run-outcome/story-run-outcome.ts";
import { resultProblemText } from "../agent-call-outcome/result-problem-text.ts";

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
  const problem = agentCallProblem("implementer", call);
  if (problem !== undefined) return { kind: "needs-human", reason: problem };
  if (call.kind === "no-result") {
    return {
      kind: "needs-human",
      reason: resultProblemText(
        "implementer",
        "implementer-result",
        call.problem,
      ),
    };
  }
  if (call.kind !== "returned") {
    throw new Error(`agentCallProblem passed over a call that ${call.kind}.`);
  }
  const { result, commits } = call;
  switch (result.outcome.kind) {
    case "done":
      if (commits === 0) {
        return {
          kind: "needs-human",
          reason:
            "the implementer said it was done, but no commit reached its story branch",
        };
      }
      return {
        kind: "drained",
        summary: result.summary,
        ...(result.subject === undefined ? {} : { subject: result.subject }),
      };
    case "needs-human":
      return {
        kind: "needs-human",
        reason: `the implementer asks: ${result.outcome.question}`,
      };
    case "split-proposed": {
      const { stories } = result.outcome;
      const titles = stories.map((story) => story.title).join("; ");
      return {
        kind: "needs-human",
        reason: `the implementer proposes splitting it into ${stories.length} stories (${titles}), which drain doesn't create`,
      };
    }
    default:
      throw new Error(
        `An implementer's outcome of an unknown kind: ${JSON.stringify(result.outcome satisfies never)}`,
      );
  }
}
