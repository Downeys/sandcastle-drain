/** The agent calls a test expects, which the stub `claude` replays. */
export type Script = {
  readonly calls: readonly ScriptedCall[];
};

/**
 * One agent call the stub answers. A call is answered by the one scripted call
 * whose text its prompt contains, and whose `matchesBefore` is the number of
 * earlier calls whose prompts contain that text too. A call that none, or
 * several, answer fails.
 *
 * Calls that run in parallel must differ by text. Otherwise which of them
 * comes first depends on timing.
 */
export type ScriptedCall = {
  /** Text that the prompt of the call this answers contains. */
  readonly promptContains: string;
  /** How many earlier calls' prompts contain the same text. Defaults to 0. */
  readonly matchesBefore?: number;
  /** The session id the call reports. Defaults to a new id, and `--resume` wins over both. */
  readonly sessionId?: string;
  /** The commits the call makes in its working folder, in order. */
  readonly commits?: readonly ScriptedCommit[];
  /**
   * Files the call writes after its commits and leaves uncommitted, by POSIX
   * path relative to the working folder: edits to tracked files, or new ones.
   */
  readonly uncommitted?: Readonly<Record<string, string>>;
  /**
   * The events between `system/init` and the `result`, in order. Defaults to
   * one assistant text, the result's.
   */
  readonly stream?: readonly StreamStep[];
  /** Fields of the call's `result` event, in Claude Code's names, over the defaults. */
  readonly result?: ResultFields;
  /** The call's exit code. Defaults to 1 if the result is an error, else 0, as Claude Code's. */
  readonly exitCode?: number;
};

export type ScriptedCommit = {
  readonly message: string;
  /** The files the commit writes, by POSIX path relative to the working folder. */
  readonly files: Readonly<Record<string, string>>;
};

/** One event of an agent call's stream. Fields use Claude Code's names. */
export type StreamStep =
  /** The assistant's text. */
  | { readonly text: string }
  /** A `compact_boundary` event, with these fields over the defaults. */
  | { readonly compaction: CompactMetadata }
  /** A `rate_limit_event`, with these fields over the defaults. */
  | { readonly rateLimit: RateLimitInfo }
  /** A subscription limit hit: an assistant event with this text and `"error": "rate_limit"`. */
  | { readonly rateLimitError: string };

/** A compaction's `compact_metadata`. */
export type CompactMetadata = {
  readonly trigger?: "auto" | "manual";
  readonly pre_tokens?: number;
  readonly post_tokens?: number;
  readonly duration_ms?: number;
};

/** A `rate_limit_event`'s `rate_limit_info`. `resetsAt` is in Unix seconds. */
export type RateLimitInfo = {
  readonly status?: "allowed" | "allowed_warning" | "rejected";
  readonly resetsAt?: number;
  readonly rateLimitType?: "five_hour" | "seven_day";
  readonly unifiedWindows?: {
    readonly five_hour?: RateLimitWindow;
    readonly seven_day?: RateLimitWindow;
  };
};

export type RateLimitWindow = {
  /** How much of the window is used, from 0 to 1. */
  readonly utilization: number;
  readonly resetsAt: number;
  readonly status: "allowed" | "allowed_warning" | "rejected";
};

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
  /** Tokens and cost by model, for the whole session. */
  readonly modelUsage?: Readonly<Record<string, ModelUsage>>;
  /** Tokens and cost by model, for this call alone (ADR 0008). */
  readonly model_usage_since_last_result?: Readonly<Record<string, ModelUsage>>;
};

/** One model's tokens and cost in a `result` event. */
export type ModelUsage = {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadInputTokens: number;
  readonly cacheCreationInputTokens: number;
  readonly costUSD: number;
  readonly webSearchRequests?: number;
  readonly contextWindow?: number;
  readonly maxOutputTokens?: number;
};
