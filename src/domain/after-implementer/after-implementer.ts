import type { AgentCallOutcome } from "../agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../implementer-result/implementer-result.ts";
import type { StoryRunOutcome } from "../story-run-outcome/story-run-outcome.ts";

/**
 * Whether a story is drained or needs a human once its implementer has
 * returned (ADR 0004). `done` with at least one commit drains the story.
 *
 * `commits` counts one agent call's commits. Once a result can be retried
 * (story 06), the caller sums them across the retries first.
 */
export function afterImplementer(
  call: AgentCallOutcome<ImplementerResult>,
): StoryRunOutcome {
  if (call.kind !== "returned") {
    throw new Error("afterImplementer covers only a returned result so far.");
  }
  const { result } = call;
  return {
    kind: "drained",
    summary: result.summary,
    ...(result.subject === undefined ? {} : { subject: result.subject }),
  };
}
