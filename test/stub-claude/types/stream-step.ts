import type { CompactMetadata } from "./compact-metadata.ts";
import type { RateLimitInfo } from "./rate-limit-info.ts";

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
