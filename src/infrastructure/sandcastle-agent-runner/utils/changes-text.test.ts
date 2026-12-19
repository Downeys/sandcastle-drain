import { describe, expect, test } from "vitest";
import type { Changes } from "../../../domain/changes/changes.ts";
import type { ChangedFile } from "../../../domain/changes/types/changed-file.ts";
import { changesText } from "./changes-text.ts";

const BASE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const HEAD = "9d1c2e7f5b3a4c6d8e0f1a2b3c4d5e6f7a8b9c0d";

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

      const text = changesText(changesOf([textFile("ledger.txt", 1, 0, diff)]));

      expect({
        whole: text.includes(`<diff>\n${diff}</diff>`),
        anyOfIt: text.includes(diff.slice(0, 100)),
      }).toEqual({ whole: given, anyOfIt: given });
    },
  );

  test("says when the story changed no files", () => {
    expect(changesText(changesOf([]))).toBe(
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
