import { readFile } from "node:fs/promises";

/** A `{{name}}` in a template. */
const PLACEHOLDER = /\{\{(\w+)\}\}/g;

/** Each template's text, by its name, read once. */
const templates = new Map<string, Promise<string>>();

/**
 * A prompt: its template, `prompts/<template>.md`, with each placeholder
 * filled in. Each placeholder is filled in one pass, so the text that fills
 * one is never read for others. A placeholder without a value is drain's
 * bug.
 */
export async function filledTemplate(
  template: string,
  values: Readonly<Record<string, string>>,
): Promise<string> {
  let text = templates.get(template);
  if (text === undefined) {
    text = readFile(
      new URL(`../prompts/${template}.md`, import.meta.url),
      "utf8",
    );
    templates.set(template, text);
  }
  return (await text).replaceAll(
    PLACEHOLDER,
    (placeholder: string, name: string) => {
      const value = values[name];
      if (value === undefined) {
        throw new Error(
          `The ${template} prompt has ${placeholder}, which drain doesn't fill.`,
        );
      }
      return value;
    },
  );
}
