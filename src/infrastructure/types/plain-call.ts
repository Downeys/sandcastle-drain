import type { AgentStep } from "../../domain/agents/agent-step/agent-step.ts";

/**
 * What drain sends an agent whose call gives no structured result, such as
 * the fixer's. What the call comes to is its commits.
 */
export type PlainPrompt = {
  readonly step: AgentStep;
  readonly prompt: string;
  /** Claude Code's flags for this call, beyond its step's settings. */
  readonly extraArgs?: readonly string[];
};
