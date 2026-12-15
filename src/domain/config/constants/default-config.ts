import type { StepSettings } from "../../step-settings/step-settings.ts";
import type { Config } from "../config.ts";

const step: StepSettings = {
  model: "claude-opus-5-5",
  effort: "high",
  compactAt: 200_000,
};

/** The config of a target repo that sets nothing (ADR 0004, ADR 0007). */
export const DEFAULT_CONFIG: Config = {
  steps: {
    implementer: { ...step, effort: "xhigh" },
    fixer: step,
    polisher: step,
    lenses: {
      completeness: step,
      conventions: step,
      security: { ...step, effort: "max" },
      "ui-ux": step,
    },
  },
};
