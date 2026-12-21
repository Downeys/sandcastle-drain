import type { Changes } from "../../domain/review/changes/changes.ts";
import type { ChangedFile } from "../../domain/review/changes/types/changed-file.ts";
import { singleQuoted } from "../utils/single-quoted.ts";

/** How many characters of diffs a prompt gives, at most. */
const DIFF_BUDGET = 100_000;

/**
 * A story's changes, or the feature's in the feature review, for a lens's or
 * the polisher's prompt: their base commit and every changed file with its
 * counts, then each file's whole diff, in the changes' order, while it fits
 * in what is left of 100,000 characters. A diff that doesn't fit is skipped,
 * never cut, and listed with the `git diff` command that prints it. So a
 * lockfile can't crowd out the code.
 *
 * `whose` says what changed them. `since` says what the base is: `base` for
 * the story's changes since it left the feature branch, or the feature's
 * since it left main, and `previous-round` for a re-review's, since the
 * commit the previous review round reviewed.
 */
export function changesText(
  { base, files }: Changes,
  {
    whose,
    since,
  }: {
    readonly whose: "story" | "feature";
    readonly since: "base" | "previous-round";
  },
): string {
  const previousRound = `the previous review round, which reviewed commit \`${base}\``;
  if (files.length === 0) {
    return since === "base"
      ? `The ${whose} changed no files since its base commit, ${base}.`
      : `The ${whose} changed no files since ${previousRound}.`;
  }
  const given: string[] = [];
  const skipped: string[] = [];
  let left = DIFF_BUDGET;
  for (const file of files) {
    if (file.diff.length <= left) {
      given.push(file.diff.endsWith("\n") ? file.diff : `${file.diff}\n`);
      left -= file.diff.length;
    } else {
      skipped.push(file.path);
    }
  }
  const parts = [
    since === "base"
      ? `The ${whose} changed these files since its base commit, ${base}:`
      : `Since ${previousRound}, the ${whose} changed these files:`,
    files.map((file) => `- \`${file.path}\`: ${countsOf(file)}`).join("\n"),
  ];
  if (given.length > 0) {
    parts.push(
      `Their diffs, as \`git diff ${base} HEAD\` prints them:`,
      `<diff>\n${given.join("")}</diff>`,
    );
  }
  if (skipped.length > 0) {
    parts.push(
      "These diffs didn't fit in this prompt. Read each with its command:",
      skipped
        .map((path) => `- \`git diff ${base} HEAD -- ${singleQuoted(path)}\``)
        .join("\n"),
    );
  }
  return parts.join("\n\n");
}

/** A changed file's lines added and deleted, or that it's binary. */
function countsOf(file: ChangedFile): string {
  switch (file.kind) {
    case "text":
      return `+${file.added} -${file.deleted}`;
    case "binary":
      return "binary";
    default:
      throw new Error(
        `A changed file of an unknown kind: ${JSON.stringify(file satisfies never)}`,
      );
  }
}
