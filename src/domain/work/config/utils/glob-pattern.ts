/** A character a regular expression would read as more than itself. */
const SPECIAL = /[$()*+./?[\\\]^{|}]/gu;

/**
 * A glob of the config's UI files as a regular expression's pattern, or
 * nothing for a glob drain doesn't read (ADR 0005). A glob matches a whole
 * path, a POSIX path from the repo's root:
 *
 * - `*` matches any characters in one folder's or file's name, so `*.css`
 *   matches only at the root
 * - `**` then `/` matches any folders, none included, so a glob that starts
 *   with them matches in any folder
 * - `**` anywhere else matches any characters, `/` included
 * - `?` matches one character other than `/`
 * - `{a,b}` matches either choice, and a choice holds no braces
 *
 * drain doesn't read a blank glob, one that starts with `/` or `!`, or one
 * with `[`, `]`, `\`, braces in braces, or a brace left open or never opened.
 */
export function globPattern(glob: string): string | undefined {
  if (glob.trim() === "" || /^[!/]|[[\\\]]/u.test(glob)) return undefined;
  return patternOf(glob);
}

function patternOf(glob: string): string | undefined {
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
      if (end === -1 || choices.includes("{")) return undefined;
      // A choice holds no braces, so each has a pattern.
      pattern += `(?:${choices
        .split(",")
        .map((choice) => patternOf(choice) ?? "")
        .join("|")})`;
      at = end + 1;
    } else if (rest.startsWith("}")) {
      return undefined;
    } else {
      pattern += (rest[0] ?? "").replaceAll(SPECIAL, String.raw`\$&`);
      at += 1;
    }
  }
  return pattern;
}
