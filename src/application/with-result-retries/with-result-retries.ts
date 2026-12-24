import type { AgentCall } from "../../domain/agents/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { AgentStep } from "../../domain/agents/agent-step/agent-step.ts";
import type { StepSettings } from "../../domain/agents/step-settings/step-settings.ts";
import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import type { StoryHeading } from "../../domain/work/story/types/story-heading.ts";
import type { LimitRetry } from "../contracts/agent-runner/types/limit-retry.ts";
import type { ResultRetry } from "../contracts/agent-runner/types/result-retry.ts";
import type { Clock } from "../contracts/clock/clock.ts";
import { withLimitWaits } from "../with-limit-waits/with-limit-waits.ts";
import { RESULT_RETRIES } from "./constants/result-retries.ts";

/**
 * Runs an agent call that ends with a structured result, then a result retry
 * (GLOSSARY.md) for each result that's missing or invalid, up to
 * `RESULT_RETRIES` of them (ADR 0004). Each retry resumes the session of
 * the call before it. The first call and each result retry run through
 * `withLimitWaits`, so a call the subscription limit stops gets its limit
 * retries, and they use up no result retries. Each call is reported as it
 * ends, and each retry before it starts, as events of the story's step, or
 * the feature review's. Returns the last call's outcome, with the commits
 * of all the calls, and the last call's session.
 */
export async function withResultRetries<R>(
  first: () => Promise<AgentCall<R>>,
  retry: (retry: ResultRetry | LimitRetry) => Promise<AgentCall<R>>,
  {
    story,
    step,
    settings,
    clock,
    onEvent,
  }: {
    readonly story: StoryHeading | null;
    readonly step: AgentStep;
    /** What every call of the step runs with. */
    readonly settings: StepSettings;
    readonly clock: Clock;
    readonly onEvent: (event: DrainEvent) => void;
  },
): Promise<{
  readonly outcome: AgentCallOutcome<R>;
  readonly session?: string;
}> {
  const waiting = { story, step, settings, clock, onEvent };
  let last = await withLimitWaits(first, retry, waiting);
  let call = last.outcome;
  let commits = commitsOf(call);
  for (
    let number = 1;
    call.kind === "no-result" && number <= RESULT_RETRIES;
    number += 1
  ) {
    onEvent({
      kind: "result-retry-started",
      story,
      step,
      retry: number,
      retries: RESULT_RETRIES,
      problem: call.problem,
    });
    const resultRetry: ResultRetry = {
      kind: "result-retry",
      session: call.session,
      problem: call.problem,
      retriesLeft: RESULT_RETRIES - number,
    };
    last = await withLimitWaits(() => retry(resultRetry), retry, waiting);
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
