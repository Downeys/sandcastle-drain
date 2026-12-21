import type { Sandbox } from "@ai-hero/sandcastle";
import type { UsageByModel } from "./usage-by-model.ts";

/**
 * A story's open sandbox, or the feature review's, and what the runner keeps
 * about it.
 */
export type OpenSandbox = {
  readonly sandbox: Sandbox;
  /** The target repo. */
  readonly root: string;
  /** The sandbox's id: the story's, or the feature review's. */
  readonly story: string;
  /** The branch it opened on: the story branch, or the feature review's. */
  readonly branch: string;
  /** The commit at `HEAD` in the sandbox when it opened. */
  readonly openingHead: string;
  /** The story run's logs folder, in the drain's folder. */
  readonly logs: string;
  /** The runner's clock. */
  readonly now: () => Date;
  /**
   * How many agent calls and check runs the sandbox has run so far, which
   * number their transcripts and logs in one sequence.
   */
  runs: number;
  /**
   * The latest `modelUsage` of each session in the sandbox, by session id,
   * for a call whose `result` event lacks its own usage (ADR 0008).
   */
  readonly sessionUsage: Map<string, UsageByModel>;
};
