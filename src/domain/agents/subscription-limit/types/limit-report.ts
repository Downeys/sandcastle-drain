/**
 * What one `rate_limit_event` in an agent call's stream says of the
 * subscription limit, in drain's names. Window names are Claude Code's, such
 * as `five_hour`, and times are in Unix seconds. Claude Code may leave any of
 * it out.
 */
export type LimitReport = {
  /** The status of the window the event is about, such as `rejected`. */
  readonly status?: string;
  /** The window the event is about, its `rateLimitType`. */
  readonly window?: string;
  /** When that window resets. */
  readonly resetsAt?: number;
  /** Every window the event reports, its `unifiedWindows`. */
  readonly windows: readonly {
    readonly name: string;
    readonly status?: string;
    readonly resetsAt?: number;
  }[];
};
