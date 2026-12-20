import type { Changes } from "../../../domain/review/changes/changes.ts";

/** The paths of the files that changes hold. */
export function pathsOf(changes: Changes): readonly string[] {
  return changes.files.map(({ path }) => path);
}
