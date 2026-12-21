import type { AgentStep } from "../../domain/agents/agent-step/agent-step.ts";

/**
 * An agent call that gives no structured result, such as the fixer's, as
 * drain asks for it, before it's made: what drain sends the agent. Made, it
 * comes to an AgentCall, whose outcome is its commits.
 */
export type PlainCall = {
  readonly step: AgentStep;
  readonly prompt: string;
  /** Claude Code's flags for this call, beyond its step's settings. */
  readonly extraArgs?: readonly string[];
};
