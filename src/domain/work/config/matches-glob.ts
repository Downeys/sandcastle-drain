import { globPattern } from "./utils/glob-pattern.ts";

/**
 * Whether a file's path, a POSIX path from the repo's root, matches one of
 * the config's UI globs (ADR 0005). The glob matches the whole path, as
 * `globPattern` reads it.
 *
 * The config refuses any glob drain doesn't read, so one here is drain's bug.
 */
export function matchesGlob(path: string, glob: string): boolean {
  const pattern = globPattern(glob);
  if (pattern === undefined) {
    throw new Error(`The glob ${JSON.stringify(glob)} isn't one drain reads.`);
  }
  return new RegExp(`^${pattern}$`, "u").test(path);
}
