/**
 * The time and tokens of some of a drain's ledger lines (ADR 0008), added
 * up. A figure an agent call didn't report counts as unknown, not as 0.
 */
export type Totals = {
  /** The agent calls' and check runs' times, added up, in milliseconds. */
  readonly durationMs: number;
  readonly agentCalls: number;
  readonly checkRuns: number;
  /** The agent calls' known tokens, every kind added up. */
  readonly tokens: number;
  /** The agent calls' known cost estimates, at list prices in US dollars. */
  readonly costUsd: number;
  /** How many agent calls reported no tokens. */
  readonly unknownTokens: number;
  /** How many agent calls reported no cost. */
  readonly unknownCost: number;
};
