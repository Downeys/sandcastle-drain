import { CODE_FENCE } from "../constants/code-fence.ts";
import { HEADING } from "../constants/heading.ts";
import { closesFence } from "./closes-fence.ts";

const SECTION = /^drain notes(?:[ \t]+#+)?$/i;

/**
 * Where a story's first `## Drain notes` section is among its lines, without
 * their line endings: from its heading up to the next `#` or `##` heading, or
 * to the end. Undefined when it has none. Headings in fenced code don't count.
 */
export function drainNotesSection(
  lines: readonly string[],
): { readonly start: number; readonly end: number } | undefined {
  let start: number | undefined;
  /** The opening marker of the fenced code the scan is in. */
  let fence: string | undefined;
  for (const [index, line] of lines.entries()) {
    if (fence !== undefined) {
      if (closesFence(line, fence)) fence = undefined;
      continue;
    }
    const level = HEADING.exec(line)?.[1]?.length;
    if (level === undefined) {
      fence = CODE_FENCE.exec(line)?.[1];
    } else if (start !== undefined && level <= 2) {
      return { start, end: index };
    } else if (
      start === undefined &&
      level === 2 &&
      SECTION.test(line.slice(level).trim())
    ) {
      start = index;
    }
  }
  return start === undefined ? undefined : { start, end: lines.length };
}
