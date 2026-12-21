import type { ZodType } from "zod";
import type { AgentStep } from "../../domain/agents/agent-step/agent-step.ts";

/**
 * What drain sends an agent whose call ends with a structured result, and
 * how it reads that result (ADR 0004): the last block tagged `tag` in its
 * reply, checked against `schema`.
 */
export type StructuredPrompt<R> = {
  readonly step: AgentStep;
  readonly prompt: string;
  readonly tag: string;
  readonly schema: ZodType<R>;
  /** Claude Code's flags for this call, beyond its step's settings. */
  readonly extraArgs?: readonly string[];
};
