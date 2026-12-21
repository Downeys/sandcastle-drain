import { expect, test } from "vitest";
import { pathsOf } from "./paths-of.ts";

test("gives the path of each changed file, text or binary, in the changes' order", () => {
  expect(
    pathsOf({
      base: "feature-tip",
      head: "ledger-tip",
      files: [
        {
          kind: "text",
          path: "src/ledger.ts",
          added: 1,
          deleted: 0,
          diff: "diff --git a/src/ledger.ts b/src/ledger.ts\n+export {};\n",
        },
        {
          kind: "binary",
          path: "docs/ledger.png",
          diff: "Binary files /dev/null and b/docs/ledger.png differ\n",
        },
      ],
    }),
  ).toEqual(["src/ledger.ts", "docs/ledger.png"]);
});
