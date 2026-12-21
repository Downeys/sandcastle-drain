/** A character a regular expression would read as more than itself. */
const SPECIAL = /[$()*+./?[\\\]^{|}]/gu;

/**
 * Whether a file's path, a POSIX path from the repo's root, matches a glob
 * (ADR 0005). The glob matches the whole path:
 *
 * - `*` matches any characters in one folder's or file's name, so `*.css`
 *   matches only at the root
 * - `**` then `/` matches any folders, none included, so a glob that starts
 *   with them matches in any folder
 * - `**` anywhere else matches any characters, `/` included
 * - `?` matches one character other than `/`
 * - `{a,b}` matches either choice, and a choice holds no braces
 *
 * The config refuses any other glob, so this one is drain's bug.
 */
export function matchesGlob(path: string, glob: string): boolean {
  return new RegExp(`^${patternOf(glob)}$`, "u").test(path);
}

/** A glob as a regular expression's pattern. */
function patternOf(glob: string): string {
  let pattern = "";
  for (let at = 0; at < glob.length;) {
    const rest = glob.slice(at);
    if (rest.startsWith("**/")) {
      pattern += "(?:[^/]*/)*";
      at += 3;
    } else if (rest.startsWith("**")) {
      pattern += ".*";
      at += 2;
    } else if (rest.startsWith("*")) {
      pattern += "[^/]*";
      at += 1;
    } else if (rest.startsWith("?")) {
      pattern += "[^/]";
      at += 1;
    } else if (rest.startsWith("{")) {
      const end = glob.indexOf("}", at);
      const choices = glob.slice(at + 1, end);
      if (end === -1 || choices.includes("{")) {
        throw new Error(
          `The glob ${JSON.stringify(glob)} isn't one drain reads.`,
        );
      }
      pattern += `(?:${choices.split(",").map(patternOf).join("|")})`;
      at = end + 1;
    } else {
      pattern += (rest[0] ?? "").replaceAll(SPECIAL, String.raw`\$&`);
      at += 1;
    }
  }
  return pattern;
}
