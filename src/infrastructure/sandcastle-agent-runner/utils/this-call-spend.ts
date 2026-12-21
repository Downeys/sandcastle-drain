import type { Tokens } from "../../../domain/accounting/tokens/tokens.ts";
import type { UsageByModel } from "../types/usage-by-model.ts";
import type { ResultEvent } from "../types/result-event.ts";

/**
 * An agent call's own tokens and cost at list prices, summed across its
 * models (ADR 0008), from its `result` event's
 * `model_usage_since_last_result`. Claude Code doesn't document that field,
 * so if it's missing, they come from the event's `modelUsage`, the session's
 * running total, less `previous`, the `modelUsage` of the session's call
 * before, model by model. A model `previous` doesn't have counts from 0.
 * Never from `usage` or `total_cost_usd`.
 */
export function thisCallSpend(
  event: ResultEvent,
  previous: UsageByModel | undefined,
): { readonly tokens: Tokens; readonly costUsd: number } | undefined {
  if (event.sinceLastResult !== undefined) return summed(event.sinceLastResult);
  if (event.modelUsage === undefined) return undefined;
  return summed(event.modelUsage, previous ?? {});
}

/** Every model's tokens and cost, less what `before` had, added up. */
function summed(
  usage: UsageByModel,
  before: UsageByModel = {},
): { readonly tokens: Tokens; readonly costUsd: number } {
  const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  let costUsd = 0;
  for (const [name, model] of Object.entries(usage)) {
    const earlier = before[name];
    tokens.input += model.input - (earlier?.input ?? 0);
    tokens.output += model.output - (earlier?.output ?? 0);
    tokens.cacheRead += model.cacheRead - (earlier?.cacheRead ?? 0);
    tokens.cacheWrite += model.cacheWrite - (earlier?.cacheWrite ?? 0);
    costUsd += model.costUsd - (earlier?.costUsd ?? 0);
  }
  return { tokens, costUsd };
}
