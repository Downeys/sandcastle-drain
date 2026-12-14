import type { StepSettings } from "../step-settings/step-settings.ts";

/** A target repo's settings for drain (GLOSSARY.md). */
export type Config = {
  readonly steps: {
    readonly implementer: StepSettings;
    readonly fixer: StepSettings;
    readonly polisher: StepSettings;
    /** Each lens's settings, by the lens's name, such as `security`. */
    readonly lenses: Readonly<Record<string, StepSettings>>;
  };
};
