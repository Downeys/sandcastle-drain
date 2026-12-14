/** A compaction's `compact_metadata`. */
export type CompactMetadata = {
  readonly trigger?: "auto" | "manual";
  readonly pre_tokens?: number;
  readonly post_tokens?: number;
  readonly duration_ms?: number;
};
