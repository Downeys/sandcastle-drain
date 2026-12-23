import type { AgentCall } from "../../domain/agents/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { AgentStep } from "../../domain/agents/agent-step/agent-step.ts";
import type { StepSettings } from "../../domain/agents/step-settings/step-settings.ts";
import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import type { StoryHeading } from "../../domain/work/story/types/story-heading.ts";
import type { LimitRetry } from "../contracts/agent-runner/types/limit-retry.ts";
import type { Clock } from "../contracts/clock/clock.ts";
import { LIMIT_RESET_MARGIN_MS } from "./constants/limit-reset-margin.ts";
import { LIMIT_RETRIES } from "./constants/limit-retries.ts";

/**
 * Runs an agent call, then, each time it or a retry of it reaches the
 * subscription limit (GLOSSARY.md), waits until a margin after the limit
 * resets and runs a limit retry, which resumes the session of the call the
 * limit stopped (ADR 0004). Each call is reported as it ends, and each wait
 * and limit retry as it starts, as events of the story's step, or the
 * feature review's. It gives up, and the outcome is `failed`, when the
 * stopped call's stream gave no reset time or no session, or when the call
 * hits the limit again after `LIMIT_RETRIES` limit retries. Returns the last
 * call's outcome, with the commits of all the calls, and the last call's
 * session.
 */
export async function withLimitWaits<R>(
  call: () => Promise<AgentCall<R>>,
  limitRetry: (retry: LimitRetry) => Promise<AgentCall<R>>,
  {
    story,
    step,
    settings,
    clock,
    onEvent,
  }: {
    readonly story: StoryHeading | null;
    readonly step: AgentStep;
    readonly settings: StepSettings;
    readonly clock: Clock;
    readonly onEvent: (event: DrainEvent) => void;
  },
): Promise<{
  readonly outcome: AgentCallOutcome<R>;
  readonly session?: string;
}> {
  const ended = (endedCall: AgentCall<R>): void => {
    onEvent({
      kind: "agent-call-ended",
      story,
      step,
      settings,
      call: endedCall,
    });
  };
  let last = await call();
  ended(last);
  let outcome = last.outcome;
  let commits = commitsOf(outcome);
  for (let retries = 0; outcome.kind === "rate-limited"; retries += 1) {
    const { limit, session } = outcome;
    if (
      limit === undefined ||
      session === undefined ||
      retries === LIMIT_RETRIES
    ) {
      outcome = {
        kind: "failed",
        reason:
          limit === undefined
            ? "it hit the subscription limit, and its stream gave no reset time"
            : session === undefined
              ? "it hit the subscription limit, and its stream gave no session to resume"
              : `it hit the subscription limit again after ${LIMIT_RETRIES} limit retries`,
      };
      break;
    }
    const until = new Date(Date.parse(limit.resetsAt) + LIMIT_RESET_MARGIN_MS);
    onEvent({
      kind: "limit-wait-started",
      story,
      step,
      limit,
      until: until.toISOString(),
      waitMs: Math.max(0, until.getTime() - clock.now().getTime()),
    });
    await clock.waitUntil(until);
    onEvent({ kind: "limit-retry-started", story, step });
    last = await limitRetry({ kind: "limit-retry", session });
    ended(last);
    outcome = last.outcome;
    commits += commitsOf(outcome);
  }
  return {
    outcome:
      outcome.kind === "returned" || outcome.kind === "no-result"
        ? { ...outcome, commits }
        : outcome,
    ...(last.session === undefined ? {} : { session: last.session }),
  };
}

/** The commits of an agent call that reached the story branch on the host. */
function commitsOf(outcome: AgentCallOutcome<unknown>): number {
  return outcome.kind === "returned" ||
    outcome.kind === "no-result" ||
    outcome.kind === "rate-limited"
    ? outcome.commits
    : 0;
}
