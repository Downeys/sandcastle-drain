import type { AgentCallOutcome } from "../../agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../implementer-result/implementer-result.ts";

/**
 * A step (GLOSSARY.md) that a story run has completed, with what it came to.
 * Later stories add the other steps.
 */
export type CompletedStep = {
  readonly step: "implementer";
  /**
   * The outcome of the step's last agent call, whose commits count those of
   * all the step's agent calls.
   */
  readonly outcome: AgentCallOutcome<ImplementerResult>;
  /**
   * The session (GLOSSARY.md) of the step's last agent call, which a later
   * step can resume. Missing when that call reported none.
   */
  readonly session?: string;
};
