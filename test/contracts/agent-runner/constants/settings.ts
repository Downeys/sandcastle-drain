import type { StepSettings } from "../../../../src/domain/agents/step-settings/step-settings.ts";

/** The implementer's step settings, unless a test gives its own. */
export const SETTINGS: StepSettings = {
  model: "claude-stub-5",
  effort: "high",
  compactAt: 200_000,
};
