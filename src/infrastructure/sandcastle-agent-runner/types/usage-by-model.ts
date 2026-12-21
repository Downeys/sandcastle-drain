import type { Tokens } from "../../../domain/accounting/tokens/tokens.ts";

/**
 * Each model's tokens and cost at list prices, by the model's name, as a
 * `result` event's `modelUsage` and `model_usage_since_last_result` give
 * them (ADR 0008).
 */
export type UsageByModel = Readonly<
  Record<string, Tokens & { readonly costUsd: number }>
>;
