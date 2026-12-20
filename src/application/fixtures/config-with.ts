import { LENSES } from "../../domain/agents/lens/constants/lenses.ts";
import type { Config } from "../../domain/work/config/config.ts";
import { DEFAULT_STEPS } from "../../domain/work/config/constants/default-steps.ts";
import { TESTS } from "./tests.ts";

/**
 * The fake config source's own config, with each of these in place of its
 * default: every step's defaults, no setup, no fast check, the full check
 * `tests`, every lens and no UI globs.
 */
export function configWith(config: Partial<Config>): Config {
  return {
    checks: { fast: [], full: [TESTS] },
    lenses: LENSES,
    uiFiles: [],
    steps: DEFAULT_STEPS,
    ...config,
  };
}
