import { flagValue } from "../../../utils/flag-value.ts";

/** The flags of an agent call's command line that its step's settings set. */
export function stepFlags(args: readonly string[]) {
  const settings = flagValue(args, "--settings");
  const parsed: unknown =
    settings === undefined ? undefined : JSON.parse(settings);
  return {
    model: flagValue(args, "--model"),
    effort: flagValue(args, "--effort"),
    maxTurns: flagValue(args, "--max-turns"),
    maxBudgetUsd: flagValue(args, "--max-budget-usd"),
    settings: parsed,
  };
}
