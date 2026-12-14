import type { AgentCallOutcome } from "../../../../domain/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../../../domain/implementer-result/implementer-result.ts";
import type { ImplementerInput } from "./implementer-input.ts";
import type { ResultRetry } from "./result-retry.ts";

/**
 * One story's sandbox (GLOSSARY.md), where its agent calls run. Each agent
 * call's commits reach the story branch on the host, even when the call
 * fails. When they can't, and the host no longer holds what the sandbox
 * holds, the call's outcome is `out-of-step`, whatever the call came to.
 */
export type StorySandbox = {
  /** Runs the implementer on the story, and reads its structured result. */
  readonly runImplementer: (
    input: ImplementerInput,
  ) => Promise<AgentCallOutcome<ImplementerResult>>;
  /**
   * A result retry (GLOSSARY.md): resumes the session of an implementer's
   * agent call whose result was missing or invalid, tells it what was wrong,
   * and reads its structured result again.
   */
  readonly retryImplementer: (
    retry: ResultRetry,
  ) => Promise<AgentCallOutcome<ImplementerResult>>;
  /** Closes the sandbox. The story branch keeps the commits that reached it. */
  readonly close: () => Promise<void>;
};
