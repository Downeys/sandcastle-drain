import { oneLine } from "./one-line.ts";

/** A failed sync of sandcastle's, by its error's first line. */
export function syncFailure(error: Error): string {
  return `sandcastle's sync failed: ${oneLine(error.message.split("\n", 1)[0] ?? "")}`;
}
