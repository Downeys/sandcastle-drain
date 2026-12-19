import type { Lens } from "../lens/lens.ts";
import { matchesGlob } from "../matches-glob/matches-glob.ts";
import type { NotApplicableLens } from "../types/not-applicable-lens.ts";

/**
 * Which of the config's lenses review a story, in the config's order
 * (ADR 0005). Every lens does, except UI/UX, which does only when a file the
 * story changed matches one of the config's UI globs. There are no default
 * UI globs.
 */
export function lensesThatApply(
  lenses: readonly Lens[],
  {
    changedFiles,
    uiFiles,
  }: {
    /** The story's changed files, as POSIX paths from the repo's root. */
    readonly changedFiles: readonly string[];
    /** The config's UI globs. */
    readonly uiFiles: readonly string[];
  },
): {
  readonly applying: readonly Lens[];
  readonly notApplicable: readonly NotApplicableLens[];
} {
  const applying: Lens[] = [];
  const notApplicable: NotApplicableLens[] = [];
  for (const lens of lenses) {
    if (lens !== "ui-ux") {
      applying.push(lens);
    } else if (uiFiles.length === 0) {
      notApplicable.push({ lens, because: "no-ui-globs" });
    } else if (
      changedFiles.some((file) =>
        uiFiles.some((glob) => matchesGlob(file, glob)),
      )
    ) {
      applying.push(lens);
    } else {
      notApplicable.push({ lens, because: "no-ui-file-changed" });
    }
  }
  return { applying, notApplicable };
}
