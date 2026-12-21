import type { UsageByModel } from "./usage-by-model.ts";

/** What drain reads from an agent call's `result` event (ADR 0004, ADR 0008). */
export type ResultEvent = {
  /** Why the call ended, such as `completed` or `max_turns`. */
  readonly terminalReason?: string;
  readonly isError: boolean;
  /** The event's `result`: the agent's last text, or why it stopped. */
  readonly text?: string;
  /** The session the call reported. */
  readonly sessionId?: string;
  /** The event's `num_turns`. */
  readonly turns?: number;
  /** The event's `modelUsage`: what the whole session took so far. */
  readonly modelUsage?: UsageByModel;
  /** The event's `model_usage_since_last_result`: what this call took. */
  readonly sinceLastResult?: UsageByModel;
};
