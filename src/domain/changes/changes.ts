import type { ChangedFile } from "./types/changed-file.ts";

/**
 * A branch's changes (GLOSSARY.md): what it holds that the branch it was cut
 * from doesn't, file by file.
 */
export type Changes = {
  /** The commit where the branch left the other: their merge-base. */
  readonly base: string;
  /** The branch's tip. */
  readonly head: string;
  /** Each file that differs between `base` and `head`, by path. */
  readonly files: readonly ChangedFile[];
};
