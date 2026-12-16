import type { AgentCall } from "../../../../domain/agent-call/agent-call.ts";
import type { ImplementerResult } from "../../../../domain/implementer-result/implementer-result.ts";
import type { StepSettings } from "../../../../domain/step-settings/step-settings.ts";
import type { CheckRunner } from "../../check-runner/check-runner.ts";
import type { ImplementerInput } from "./implementer-input.ts";
import type { ResultRetry } from "./result-retry.ts";

/**
 * One story's sandbox (GLOSSARY.md), where its agent calls run. Each agent
 * call's commits reach the story branch on the host, even when the call
 * fails. When they can't, and the host no longer holds what the sandbox
 * holds, the call's outcome is `out-of-step`, whatever the call came to.
 *
 * Each agent call gives back what it took, and its transcript is saved in
 * the drain's folder (ADR 0008), whatever its outcome.
 */
export type StorySandbox = {
  /**
   * Runs the implementer on the story, with the implementer's step settings,
   * and reads its structured result.
   */
  readonly runImplementer: (
    input: ImplementerInput,
    settings: StepSettings,
  ) => Promise<AgentCall<ImplementerResult>>;
  /**
   * A result retry (GLOSSARY.md): resumes the session of an implementer's
   * agent call whose result was missing or invalid, tells it what was wrong,
   * and reads its structured result again. It runs with the implementer's
   * step settings, whose limits apply to it afresh.
   */
  readonly retryImplementer: (
    retry: ResultRetry,
    settings: StepSettings,
  ) => Promise<AgentCall<ImplementerResult>>;
  /**
   * Runs the target repo's setup and checks in the sandbox. Its check runs
   * and the agent calls are numbered in one sequence, in their logs and
   * transcripts.
   */
  readonly checks: CheckRunner;
  /** Closes the sandbox. The story branch keeps the commits that reached it. */
  readonly close: () => Promise<void>;
};
