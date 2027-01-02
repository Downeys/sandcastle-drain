// The layout check (ADR 0010, .claude/rules/file-layout.md). It reads files as
// prettier formats them, where every top-level export starts a line.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/** The domain's groups, one for each section of GLOSSARY.md. */
const DOMAIN_GROUPS = [
  "work",
  "drains",
  "agents",
  "checks",
  "review",
  "delivery",
  "accounting",
];

/** The folders a concept's other files go in, by kind. They hold only files. */
const KINDS: ReadonlySet<string> = new Set([
  "types",
  "constants",
  "utils",
  "config",
  "fakes",
  "fixtures",
  "prompts",
  "dockerfiles",
]);

/** The layer folders, the grouping folders and test/: they hold only folders. */
const FOLDERS_ONLY = new RegExp(
  `^(?:src/(?:domain|application|infrastructure|presentation)|src/domain/(?:${DOMAIN_GROUPS.join("|")})|src/application/contracts|test|test/contracts)$`,
);

/** A top-level export of one name, such as `export type Story =`. */
const DECLARATION =
  /^export (?:declare )?(?:async )?(?:abstract )?(?:function|const|let|var|class|type|interface|enum|namespace)\b(?!\s*[{*])/gm;

/**
 * Lists every file and folder under `root`'s src/ and test/ that breaks the
 * layout rules, each as `path: reason` with a POSIX path from `root`.
 */
export async function checkFileLayout(root: string): Promise<string[]> {
  const problems = await Promise.all(
    ["src", "test"].map((top) => checkFolder(root, top)),
  );
  return problems.flat().toSorted();
}

async function checkFolder(
  root: string,
  folder: string,
  inKind = false,
): Promise<string[]> {
  const entries = await readdir(path.join(root, folder), {
    withFileTypes: true,
  });
  const name = path.posix.basename(folder);
  const main = `${name}.ts`;
  const hasMain = entries.some(
    (entry) => entry.isFile() && entry.name === main,
  );
  // A concept named like a kind, such as Config, holds its own main file.
  const isKind = KINDS.has(name) && !hasMain;
  const isConcept =
    folder.startsWith("src/") && !FOLDERS_ONLY.test(folder) && !isKind;
  // A folder in a kind folder is already a break of its own.
  const missingMain =
    isConcept && !inKind && !hasMain
      ? [`${folder}: is a concept folder without its main file, ${main}`]
      : [];
  const problems = await Promise.all(
    entries
      .filter((entry) => entry.name !== "node_modules")
      .map(async (entry) => {
        const file = `${folder}/${entry.name}`;
        if (entry.isDirectory()) {
          const misplaced = [
            ...(isKind
              ? [
                  `${file}: is a folder in a kind folder, which holds only files`,
                ]
              : []),
            ...(folder === "src/domain" && !DOMAIN_GROUPS.includes(entry.name)
              ? [
                  `${file}: is a folder in src/domain/, which holds only the groups of GLOSSARY.md's sections`,
                ]
              : []),
          ];
          return [...misplaced, ...(await checkFolder(root, file, isKind))];
        }
        const reasons = [
          ...placement(folder, entry.name),
          ...(isModule(entry.name)
            ? exportsOf(await readFile(path.join(root, file), "utf8"))
            : []),
        ];
        return reasons.map((reason) => `${file}: ${reason}`);
      }),
  );
  return [...missingMain, ...problems.flat()];
}

/** A TypeScript file other than a test, whose exports the rules count. */
function isModule(name: string): boolean {
  return name.endsWith(".ts") && !name.endsWith(".test.ts");
}

function placement(folder: string, name: string): string[] {
  if (folder === "src") {
    return name === "main.ts"
      ? []
      : ["is a file in src/, which holds only main.ts and folders"];
  }
  return FOLDERS_ONLY.test(folder)
    ? ["is a file in a folder that holds only folders"]
    : [];
}

function exportsOf(source: string): string[] {
  const names = source.match(DECLARATION)?.length ?? 0;
  return [
    ...(/^export default\b/m.test(source) ? ["has a default export"] : []),
    ...(/^export (?:type )?\{/m.test(source) ? ["exports through a list"] : []),
    ...(/^export (?:type )?\*/m.test(source)
      ? ["re-exports another file"]
      : []),
    ...(names > 1 ? [`exports ${names} names, where a file exports one`] : []),
  ];
}
