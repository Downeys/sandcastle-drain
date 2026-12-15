import type { ModelUsage } from "./model-usage.ts";

/** The fields of Claude Code's `result` event that a script can set. */
export type ResultFields = {
  /** The agent's final text. Defaults to the last assistant text. */
  readonly result?: string;
  /** `success`, or an early end such as `error_max_turns` or `error_max_budget_usd`. */
  readonly subtype?: string;
  readonly is_error?: boolean;
  /** Why the call ended: `completed`, `max_turns`, `budget_exhausted`, `rapid_refill_breaker`… */
  readonly terminal_reason?: string;
  readonly num_turns?: number;
  /** 429 when the call hit the subscription limit. */
  readonly api_error_status?: number | null;
  /** The main loop's tokens in the last message, which drain doesn't read (ADR 0008). */
  readonly usage?: {
    readonly input_tokens: number;
    readonly output_tokens: number;
    readonly cache_read_input_tokens: number;
    readonly cache_creation_input_tokens: number;
  };
  /** The whole session's cost, which drain doesn't read (ADR 0008). */
  readonly total_cost_usd?: number;
  /** Tokens and cost by model, for the whole session. */
  readonly modelUsage?: Readonly<Record<string, ModelUsage>>;
  /** Tokens and cost by model, for this call alone (ADR 0008). */
  readonly model_usage_since_last_result?: Readonly<Record<string, ModelUsage>>;
};
