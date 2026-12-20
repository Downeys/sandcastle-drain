import type { Check } from "../../checks/check/check.ts";
import type { Lens } from "../../agents/lens/lens.ts";
import type { StepSettings } from "../../agents/step-settings/step-settings.ts";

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
  /** The lenses that review each story, in the order drain reports them (ADR 0005). */
  readonly lenses: readonly [Lens, ...Lens[]];
  /**
   * The globs of the repo's UI files, each from the repo's root. The UI/UX
   * lens applies only to a story that changed a file one of them matches
   * (ADR 0005).
   */
  readonly uiFiles: readonly string[];
  readonly steps: {
    readonly implementer: StepSettings;
    readonly fixer: StepSettings;
    readonly polisher: StepSettings;
    /** Each lens's settings, by the lens's name, such as `security`. */
    readonly lenses: Readonly<Record<Lens, StepSettings>>;
  };
};
