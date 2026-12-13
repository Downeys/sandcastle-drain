const HEADING = /^(#{1,6})(?:[ \t]|$)/;
const SECTION = /^acceptance criteria(?:[ \t]+#+)?$/i;
const ITEM = /^( *)(?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$)/;
const FENCE = /^ *(`{3,}|~{3,})/;

type Item = {
  /** How far the item's own text is indented, past its marker. */
  readonly indent: number;
  readonly lines: string[];
};

/**
 * The criteria listed under a story's `## Acceptance criteria` heading, or
 * undefined if it has no such heading.
 *
 * Each top-level list item is one criterion. The lines and items indented
 * under it belong to it. The section ends at the next `#` or `##` heading,
 * and headings and items in fenced code don't count.
 */
export function acceptanceCriteria(body: string): string[] | undefined {
  const criteria: string[] = [];
  let inSection = false;
  /** The opening marker of the fenced code the scan is in. */
  let fence: string | undefined;
  /** How far the section's top-level items are indented. */
  let topLevel: number | undefined;
  let item: Item | undefined;
  let afterBlank = false;

  const endItem = (): void => {
    const text = item?.lines.join("\n").trim();
    if (text) criteria.push(text);
    item = undefined;
  };

  for (const line of body.split("\n")) {
    if (fence !== undefined) {
      if (closesFence(line, fence)) fence = undefined;
      item?.lines.push(dedent(line, item.indent));
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading !== null) {
      const level = heading[1]?.length ?? 0;
      if (!inSection) {
        inSection = level === 2 && SECTION.test(line.slice(level).trim());
        continue;
      }
      if (level <= 2) break;
      endItem();
      continue;
    }
    if (!inSection) {
      fence = FENCE.exec(line)?.[1];
      continue;
    }

    const blank = line.trim() === "";
    const marker = ITEM.exec(line);
    const indent = marker?.[1]?.length ?? 0;
    if (marker !== null && (topLevel === undefined || indent <= topLevel)) {
      endItem();
      topLevel ??= indent;
      item = {
        indent: Math.max(marker[0].length, indent + 2),
        lines: [line.slice(marker[0].length)],
      };
    } else if (item !== undefined && blank) {
      item.lines.push("");
    } else if (item !== undefined && indentOf(line) >= item.indent) {
      item.lines.push(line.slice(item.indent));
      fence = FENCE.exec(line)?.[1];
    } else if (item !== undefined && !afterBlank) {
      // A lazy line, which carries on the item's last paragraph.
      item.lines.push(line.trimStart());
    } else {
      endItem();
      fence = FENCE.exec(line)?.[1];
    }
    afterBlank = blank;
  }

  endItem();
  return inSection ? criteria : undefined;
}

function closesFence(line: string, fence: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.length >= fence.length &&
    trimmed === fence.charAt(0).repeat(trimmed.length)
  );
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/** Removes up to `indent` leading spaces. */
function dedent(line: string, indent: number): string {
  return line.slice(Math.min(indent, indentOf(line)));
}
