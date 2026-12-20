import type { StepSettings } from "../../../agents/step-settings/step-settings.ts";
import type { Config } from "../config.ts";

const step: StepSettings = {
  model: "claude-opus-5-5",
  effort: "high",
  compactAt: 200_000,
};

/** The settings of each step that a target repo's config doesn't set (ADR 0004, ADR 0007). */
export const DEFAULT_STEPS: Config["steps"] = {
  implementer: { ...step, effort: "xhigh" },
  fixer: step,
  polisher: step,
  lenses: {
    completeness: step,
    conventions: step,
    security: { ...step, effort: "max" },
    "ui-ux": step,
  },
};
