import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, onTestFinished, test } from "vitest";
import { filledTemplate } from "./filled-template.ts";

test("fills each placeholder of a template in the prompts folder it's given", async () => {
  const prompts = await promptsFolder({
    greeting: "Hello {{name}}, from {{place}}.\n",
  });

  const filled = await filledTemplate(prompts, "greeting", {
    name: "Ada",
    place: "the ledger",
  });

  expect(filled).toBe("Hello Ada, from the ledger.\n");
});

test("fills each placeholder in one pass, so the text that fills one is never read for others", async () => {
  const prompts = await promptsFolder({ story: "{{title}}\n\n{{text}}\n" });

  const filled = await filledTemplate(prompts, "story", {
    title: "Write {{text}} to the ledger",
    text: "Each agent call appends a line.",
  });

  expect(filled).toBe(
    "Write {{text}} to the ledger\n\nEach agent call appends a line.\n",
  );
});

test("reads each folder's own template, where two folders' templates share a name", async () => {
  const first = await promptsFolder({ role: "You are the {{who}}.\n" });
  const second = await promptsFolder({ role: "The {{who}} again.\n" });

  const filled = [
    await filledTemplate(first, "role", { who: "fixer" }),
    await filledTemplate(second, "role", { who: "fixer" }),
  ];

  expect(filled).toEqual(["You are the fixer.\n", "The fixer again.\n"]);
});

test("a placeholder without a value is drain's bug", async () => {
  const prompts = await promptsFolder({ lens: "Review {{changes}}.\n" });

  await expect(filledTemplate(prompts, "lens", {})).rejects.toThrow(
    "The lens prompt has {{changes}}, which drain doesn't fill.",
  );
});

test("every template's name is unique across the adapters' prompts folders", async () => {
  const infrastructure = path.join(import.meta.dirname, "..");
  const names: string[] = [];
  for (const adapter of await readdir(infrastructure)) {
    const prompts = path.join(infrastructure, adapter, "prompts");
    const templates = await readdir(prompts).catch(() => []);
    names.push(...templates.filter((name) => name.endsWith(".md")));
  }

  const repeated = names.filter((name, index) => names.indexOf(name) < index);

  expect({ found: names.length > 0, repeated }).toEqual({
    found: true,
    repeated: [],
  });
});

/**
 * A new prompts folder, removed when the test finishes, with each template
 * as `<name>.md`.
 */
async function promptsFolder(
  templates: Readonly<Record<string, string>>,
): Promise<URL> {
  const folder = await mkdtemp(path.join(tmpdir(), "drain-prompts-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(templates)) {
    await writeFile(path.join(folder, `${name}.md`), text);
  }
  return pathToFileURL(`${folder}${path.sep}`);
}
