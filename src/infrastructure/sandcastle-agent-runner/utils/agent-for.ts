import { claudeCode, type AgentProvider } from "@ai-hero/sandcastle";
import type { StepSettings } from "../../../domain/agents/step-settings/step-settings.ts";
import { PRE_COMPACT_HOOK } from "../constants/pre-compact-hook.ts";

/**
 * Claude Code with a step's settings (ADR 0004, ADR 0007): its model and
 * effort, its limits when they're set, and in its `--settings` the
 * compaction window and the `PreCompact` hook. Without `--effort`, Claude
 * Code runs at `medium`, and without a window it picks its own.
 */
export function agentFor(
  settings: StepSettings,
  extraArgs?: readonly string[],
): AgentProvider {
  const { model, effort, maxTurns, maxBudgetUsd, compactAt } = settings;
  return claudeCode(model, {
    effort,
    ...(maxTurns === undefined ? {} : { maxTurns }),
    ...(maxBudgetUsd === undefined ? {} : { maxBudgetUsd }),
    config: {
      autoCompactWindow: compactAt,
      hooks: {
        PreCompact: [
          { hooks: [{ type: "command", command: PRE_COMPACT_HOOK }] },
        ],
      },
    },
    ...(extraArgs === undefined ? {} : { extraArgs }),
  });
}
