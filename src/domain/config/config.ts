import type { Check } from "../check/check.ts";
import type { StepSettings } from "../step-settings/step-settings.ts";

/** A target repo's settings for drain (GLOSSARY.md). */
export type Config = {
  /**
   * The target repo's setup (GLOSSARY.md), which prepares a fresh copy of a
   * story's code, if it needs one.
   */
  readonly setup?: string;
  /** The target repo's checks, in each check tier, in order (ADR 0004). */
  readonly checks: {
    /** The checks the implementer runs while it works. */
    readonly fast: readonly Check[];
    /** The checks that decide whether a story is green: at least one. */
    readonly full: readonly [Check, ...Check[]];
  };
  readonly steps: {
    readonly implementer: StepSettings;
    readonly fixer: StepSettings;
    readonly polisher: StepSettings;
    /** Each lens's settings, by the lens's name, such as `security`. */
    readonly lenses: Readonly<Record<string, StepSettings>>;
  };
};
