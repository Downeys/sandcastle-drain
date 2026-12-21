import { readFile } from "node:fs/promises";

/** A `{{name}}` in a template. */
const PLACEHOLDER = /\{\{(\w+)\}\}/g;

/** Each template's text, by its file's URL, read once. */
const templates = new Map<string, Promise<string>>();

/**
 * A prompt: its template, `<template>.md` in the `prompts` folder, with each
 * placeholder filled in. Each placeholder is filled in one pass, so the text
 * that fills one is never read for others. A placeholder without a value is
 * drain's bug.
 */
export async function filledTemplate(
  prompts: URL,
  template: string,
  values: Readonly<Record<string, string>>,
): Promise<string> {
  const file = new URL(`${template}.md`, prompts);
  let text = templates.get(file.href);
  if (text === undefined) {
    text = readFile(file, "utf8");
    templates.set(file.href, text);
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
