import type { SandboxOpening } from "./types/sandbox-opening.ts";

/** Runs a story's agents, each story in a sandbox of its own (ADR 0003). */
export type AgentRunner = {
  /**
   * Opens a sandbox for a story run, on the story's branch, which must exist.
   * The caller closes the sandbox it opened.
   */
  readonly openSandbox: (story: {
    readonly id: string;
    readonly branch: string;
  }) => Promise<SandboxOpening>;
};
