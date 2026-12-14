import { drainNotesSection } from "./drain-notes-section.ts";

/**
 * A story's body without its `## Drain notes` sections, so the notes drain
 * wrote never reach an agent's prompt.
 */
export function withoutDrainNotes(body: string): string {
  const lines = body.split("\n");
  for (
    let section = drainNotesSection(lines);
    section !== undefined;
    section = drainNotesSection(lines)
  ) {
    lines.splice(section.start, section.end - section.start);
  }
  return lines.join("\n").trim();
}
