import type { AgentCallOutcome } from "../../../../domain/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../../../domain/implementer-result/implementer-result.ts";
import type { ImplementerInput } from "./implementer-input.ts";

/** One story's sandbox (GLOSSARY.md), where its agent calls run. */
export type StorySandbox = {
  /**
   * Runs the implementer on the story, and reads its structured result. Its
   * commits reach the story branch on the host, even when the call fails.
   * When they can't, and the host no longer holds what the sandbox holds,
   * the outcome is `out-of-step`, whatever the call came to.
   */
  readonly runImplementer: (
    input: ImplementerInput,
  ) => Promise<AgentCallOutcome<ImplementerResult>>;
  /** Closes the sandbox. The story branch keeps the commits that reached it. */
  readonly close: () => Promise<void>;
};
