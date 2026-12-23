import type { AgentCall } from "../../../../domain/agents/agent-call/agent-call.ts";
import type { Finding } from "../../../../domain/review/finding/finding.ts";
import type { ImplementerResult } from "../../../../domain/agents/implementer-result/implementer-result.ts";
import type { Lens } from "../../../../domain/agents/lens/lens.ts";
import type { PolisherResult } from "../../../../domain/agents/polisher-result/polisher-result.ts";
import type { StepSettings } from "../../../../domain/agents/step-settings/step-settings.ts";
import type { CheckRunner } from "../../check-runner/check-runner.ts";
import type { FixerInput } from "./fixer-input.ts";
import type { FixerResume } from "./fixer-resume.ts";
import type { ImplementerInput } from "./implementer-input.ts";
import type { LensCopiesAddition } from "./lens-copies-addition.ts";
import type { LimitRetry } from "./limit-retry.ts";
import type { PolisherInput } from "./polisher-input.ts";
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
   * Resumes the session of an implementer's agent call, and reads its
   * structured result again. It runs with the implementer's step settings,
   * whose limits apply to it afresh.
   *
   * - A result retry (GLOSSARY.md) follows a call whose result was missing
   *   or invalid, and tells it what was wrong.
   * - A limit retry (GLOSSARY.md) follows a call that the subscription limit
   *   stopped, once the limit has reset. It tells the implementer that its
   *   commits are kept, and that what it left uncommitted was discarded.
   */
  readonly retryImplementer: (
    retry: ResultRetry | LimitRetry,
    settings: StepSettings,
  ) => Promise<AgentCall<ImplementerResult>>;
  /**
   * Runs the fixer on the story branch, with the fixer's step settings, to
   * make the failing full checks pass. Its agent call returns no structured
   * result: what it comes to is its commits.
   */
  readonly runFixer: (
    input: FixerInput,
    settings: StepSettings,
  ) => Promise<AgentCall<null>>;
  /**
   * Resumes the session of the fix loop's previous fixer call, and tells it
   * which full checks still fail. It runs with the fixer's step settings,
   * whose limits apply to it afresh.
   */
  readonly resumeFixer: (
    resume: FixerResume,
    settings: StepSettings,
  ) => Promise<AgentCall<null>>;
  /**
   * A limit retry of a fixer's agent call, as the implementer's is, with the
   * fixer's step settings.
   */
  readonly retryFixer: (
    retry: LimitRetry,
    settings: StepSettings,
  ) => Promise<AgentCall<null>>;
  /**
   * Runs the polisher on the story branch in a fresh session, with the
   * polisher's step settings, to resolve the findings routed to it, and
   * reads its structured result. A result whose dispositions don't answer
   * each of those findings exactly once fails its schema.
   */
  readonly runPolisher: (
    input: PolisherInput,
    settings: StepSettings,
  ) => Promise<AgentCall<PolisherResult>>;
  /**
   * A result retry or a limit retry of the polisher's agent call, as the
   * implementer's are. The findings are those of its first call, which the
   * result must still cover.
   */
  readonly retryPolisher: (
    findings: readonly Finding[],
    retry: ResultRetry | LimitRetry,
    settings: StepSettings,
  ) => Promise<AgentCall<PolisherResult>>;
  /**
   * Adds a lens copy (GLOSSARY.md) for each of these lenses, cut from the
   * sandbox's `HEAD`, for one review round. If one can't be added, none are
   * left. The caller removes the copies it added.
   */
  readonly addLensCopies: (
    lenses: readonly Lens[],
  ) => Promise<LensCopiesAddition>;
  /**
   * Runs the target repo's setup and checks in the sandbox. Its check runs
   * and the agent calls are numbered in one sequence, in their logs and
   * transcripts.
   */
  readonly checks: CheckRunner;
  /** Closes the sandbox. The story branch keeps the commits that reached it. */
  readonly close: () => Promise<void>;
};
