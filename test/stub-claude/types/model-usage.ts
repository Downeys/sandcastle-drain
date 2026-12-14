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
