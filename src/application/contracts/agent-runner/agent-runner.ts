import type { SandboxOpening } from "./types/sandbox-opening.ts";

/**
 * Runs a story's agents, each story in a sandbox of its own, and the feature
 * review's in one of its own (ADR 0003).
 */
export type AgentRunner = {
  /**
   * Opens a sandbox for a story run, by the story's id, or for the feature
   * review, by `FEATURE_REVIEW_SANDBOX`, on its branch, which must exist. The
   * id names the sandbox's folder of logs and transcripts in the drain's
   * folder. The caller closes the sandbox it opened.
   */
  readonly openSandbox: (story: {
    readonly id: string;
    readonly branch: string;
  }) => Promise<SandboxOpening>;
};
