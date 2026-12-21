import { readFile } from "node:fs/promises";
import path from "node:path";

/** Each file's bytes in base64, by its POSIX path in the folder. */
export async function base64Files(
  folder: string,
  files: readonly string[],
): Promise<Record<string, string>> {
  return Object.fromEntries(
    await Promise.all(
      files.map(async (file): Promise<[string, string]> => [
        file,
        (await readFile(path.join(folder, file))).toString("base64"),
      ]),
    ),
  );
}
