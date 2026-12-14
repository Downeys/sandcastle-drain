import { FRONTMATTER_FENCE } from "../constants/frontmatter-fence.ts";
import { drainNotesSection } from "./drain-notes-section.ts";

/**
 * A story file's text with a drain note (GLOSSARY.md) added, dated `now` in
 * UTC, as the last item of its `## Drain notes` section. A story without one
 * gets the section at its end. The note's other lines are indented under
 * its item, and the new lines take the line ending of the file's first line.
 * The rest of the file stays as it was, byte for byte.
 */
export function withDrainNote(text: string, note: string, now: Date): string {
  const firstNewline = text.indexOf("\n");
  const eol = text.charAt(firstNewline - 1) === "\r" ? "\r\n" : "\n";
  const [first = "", ...rest] = note.split(/\r?\n/);
  const item = [
    `- ${dated(now)}: ${first}`,
    ...rest.map((line) => (line === "" ? "" : `  ${line}`)),
  ];
  const ended = text === "" || text.endsWith("\n") ? text : `${text}${eol}`;

  // Each line keeps its CR, if it has one.
  const lines = ended.split("\n");
  const plain = lines.map((line) => line.replace(/\r$/, ""));
  const body = bodyStart(plain);
  const section = drainNotesSection(plain.slice(body));
  if (section === undefined) {
    return [ended, "## Drain notes", "", ...item, ""].join(eol);
  }

  const start = body + section.start;
  let last = body + section.end - 1;
  while (last > start && plain[last]?.trim() === "") last -= 1;
  // A blank line between the heading and its first item.
  const added = last === start ? ["", ...item] : item;
  const cr = eol === "\r\n" ? "\r" : "";
  lines.splice(last + 1, 0, ...added.map((line) => `${line}${cr}`));
  return lines.join("\n");
}

/** A note's date: the UTC date and time to the minute. */
function dated(now: Date): string {
  const [date = "", time = ""] = now.toISOString().split("T");
  return `${date} ${time.slice(0, 5)} UTC`;
}

/** The index of the first line after the frontmatter, or 0 without one. */
function bodyStart(lines: readonly string[]): number {
  if (!FRONTMATTER_FENCE.test(lines[0]?.replace(/^﻿/, "") ?? "")) {
    return 0;
  }
  const end = lines.findIndex(
    (line, index) => index > 0 && FRONTMATTER_FENCE.test(line),
  );
  return end === -1 ? 0 : end + 1;
}
