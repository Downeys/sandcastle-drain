import { globPattern } from "./utils/glob-pattern.ts";

/**
 * Whether drain reads this glob of the config's UI files (ADR 0005): one of
 * `*`, `**`, `?` and `{a,b}` from the repo's root, as `matchesGlob` matches
 * them.
 */
export function isGlob(glob: string): boolean {
  return globPattern(glob) !== undefined;
}
