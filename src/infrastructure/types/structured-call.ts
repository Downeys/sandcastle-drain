import type { ZodType } from "zod";
import type { AgentStep } from "../../domain/agents/agent-step/agent-step.ts";

/**
 * An agent call that ends with a structured result, as drain asks for it,
 * before it's made: what drain sends the agent, and how it reads the result
 * (ADR 0004), the last block tagged `tag` in its reply, checked against
 * `schema`. Made, it comes to an AgentCall.
 */
export type StructuredCall<R> = {
  readonly step: AgentStep;
  readonly prompt: string;
  readonly tag: string;
  readonly schema: ZodType<R>;
  /** Claude Code's flags for this call, beyond its step's settings. */
  readonly extraArgs?: readonly string[];
};
