import { describe, expect, test } from "vitest";
import type { Changes } from "../../../domain/review/changes/changes.ts";
import type { ChangedFile } from "../../../domain/review/changes/types/changed-file.ts";
import { changesText } from "./changes-text.ts";

const BASE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const HEAD = "9d1c2e7f5b3a4c6d8e0f1a2b3c4d5e6f7a8b9c0d";

/** The story's changes since it left the feature branch. */
const SINCE_BASE = { whose: "story", since: "base" } as const;

const README_DIFF =
  "diff --git a/README.md b/README.md\n--- a/README.md\n+++ b/README.md\n-# Scratch\n+# Ledger\n";
const LEDGER_DIFF =
  "diff --git a/ledger.txt b/ledger.txt\n--- /dev/null\n+++ b/ledger.txt\n+one line per agent call\n";

describe("changesText", () => {
  test("lists every changed file with its counts, then gives every diff whole when all fit", () => {
    const text = changesText(
      changesOf([
        textFile("README.md", 1, 1, README_DIFF),
        textFile("ledger.txt", 1, 0, LEDGER_DIFF),
      ]),
      SINCE_BASE,
    );

    expect(text)
      .toBe(`The story changed these files since its base commit, ${BASE}:

- \`README.md\`: +1 -1
- \`ledger.txt\`: +1 -0

Their diffs, as \`git diff ${BASE} HEAD\` prints them:

<diff>
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
-# Scratch
+# Ledger
diff --git a/ledger.txt b/ledger.txt
--- /dev/null
+++ b/ledger.txt
+one line per agent call
</diff>`);
  });

  test("skips a diff that doesn't fit in what is left of 100,000 characters, and still gives a later one that does", () => {
    const big = diffOfLength("package-lock.json", 99_990);

    const text = changesText(
      changesOf([
        textFile("README.md", 1, 1, README_DIFF),
        textFile("package-lock.json", 4_000, 3_000, big),
        textFile("ledger.txt", 1, 0, LEDGER_DIFF),
      ]),
      SINCE_BASE,
    );

    expect({
      readme: text.includes(README_DIFF),
      lockfile: text.includes(big.slice(0, 200)),
      ledger: text.includes(LEDGER_DIFF),
      listed: text.includes("- `package-lock.json`: +4000 -3000"),
    }).toEqual({ readme: true, lockfile: false, ledger: true, listed: true });
  });

  test("lists each skipped file with the git diff command that prints its diff, its path quoted for the shell", () => {
    const text = changesText(
      changesOf([
        textFile("notes/it's big.txt", 9, 0, diffOfLength("big", 100_001)),
      ]),
      SINCE_BASE,
    );

    expect(text)
      .toBe(`The story changed these files since its base commit, ${BASE}:

- \`notes/it's big.txt\`: +9 -0

These diffs didn't fit in this prompt. Read each with its command:

- \`git diff ${BASE} HEAD -- 'notes/it'\\''s big.txt'\``);
  });

  test("lists a binary file as binary, and gives its diff", () => {
    const diff =
      "diff --git a/data/blob.bin b/data/blob.bin\nBinary files /dev/null and b/data/blob.bin differ\n";

    const text = changesText(
      changesOf([{ kind: "binary", path: "data/blob.bin", diff }]),
      SINCE_BASE,
    );

    expect({
      listed: text.includes("- `data/blob.bin`: binary\n"),
      diff: text.includes(`<diff>\n${diff}</diff>`),
    }).toEqual({ listed: true, diff: true });
  });

  test.each([
    { length: 100_000, given: true },
    { length: 100_001, given: false },
  ])(
    "never cuts a diff partway: a diff of $length characters is given whole: $given",
    ({ length, given }) => {
      const diff = diffOfLength("ledger.txt", length);

      const text = changesText(
        changesOf([textFile("ledger.txt", 1, 0, diff)]),
        SINCE_BASE,
      );

      expect({
        whole: text.includes(`<diff>\n${diff}</diff>`),
        anyOfIt: text.includes(diff.slice(0, 100)),
      }).toEqual({ whole: given, anyOfIt: given });
    },
  );

  test("in a re-review, names the commit the previous round reviewed as the base", () => {
    const text = changesText(
      changesOf([textFile("ledger.txt", 1, 0, LEDGER_DIFF)]),
      { whose: "story", since: "previous-round" },
    );

    expect(text)
      .toBe(`Since the previous review round, which reviewed commit \`${BASE}\`, the story changed these files:

- \`ledger.txt\`: +1 -0

Their diffs, as \`git diff ${BASE} HEAD\` prints them:

<diff>
diff --git a/ledger.txt b/ledger.txt
--- /dev/null
+++ b/ledger.txt
+one line per agent call
</diff>`);
  });

  test("in a re-review, says when the story changed no files since the previous round", () => {
    expect(
      changesText(changesOf([]), { whose: "story", since: "previous-round" }),
    ).toBe(
      `The story changed no files since the previous review round, which reviewed commit \`${BASE}\`.`,
    );
  });

  test("names the feature for the feature review's changes since their base", () => {
    const text = changesText(
      changesOf([textFile("ledger.txt", 1, 0, LEDGER_DIFF)]),
      { whose: "feature", since: "base" },
    );

    expect(text.split("\n\n").slice(0, 2)).toEqual([
      `The feature changed these files since its base commit, ${BASE}:`,
      "- `ledger.txt`: +1 -0",
    ]);
  });

  test("says when the feature changed no files", () => {
    expect(
      changesText(changesOf([]), { whose: "feature", since: "base" }),
    ).toBe(`The feature changed no files since its base commit, ${BASE}.`);
  });

  test("says when the story changed no files", () => {
    expect(changesText(changesOf([]), SINCE_BASE)).toBe(
      `The story changed no files since its base commit, ${BASE}.`,
    );
  });
});

function changesOf(files: readonly ChangedFile[]): Changes {
  return { base: BASE, head: HEAD, files };
}

function textFile(
  path: string,
  added: number,
  deleted: number,
  diff: string,
): ChangedFile {
  return { kind: "text", path, added, deleted, diff };
}

/** A diff that adds one long line to a file, exactly this long. */
function diffOfLength(path: string, length: number): string {
  const header = `diff --git a/${path} b/${path}\n--- /dev/null\n+++ b/${path}\n`;
  return `${header}+${"x".repeat(length - header.length - 2)}\n`;
}
