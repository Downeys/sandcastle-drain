/** The tokens an agent call used, summed across its models (ADR 0008). */
export type Tokens = {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
};
