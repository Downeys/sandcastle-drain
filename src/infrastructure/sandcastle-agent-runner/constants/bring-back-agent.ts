import type { AgentProvider } from "@ai-hero/sandcastle";

/**
 * An agent whose command does nothing (ADR 0004). sandcastle brings a run's
 * commits back only after the run succeeds, so drain runs this right after an
 * agent call that failed, to bring that call's commits back. It's no agent
 * call, so drain doesn't mark it, and stage 3's provider gives it no token.
 */
export const BRING_BACK_AGENT: AgentProvider = {
  name: "bring-back",
  env: {},
  captureSessions: false,
  buildPrintCommand: () => ({ command: "true" }),
  parseStreamLine: () => [],
};
