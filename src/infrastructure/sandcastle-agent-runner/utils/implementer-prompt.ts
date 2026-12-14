import { readFile } from "node:fs/promises";
import type { ImplementerInput } from "../../../application/contracts/agent-runner/types/implementer-input.ts";

/** A `{{name}}` in the template. */
const PLACEHOLDER = /\{\{(\w+)\}\}/g;

let template: Promise<string> | undefined;

/**
 * The implementer's prompt: its template, `prompts/implementer.md`, with the
 * feature, the story and the drained stories filled in. Each placeholder is
 * filled in one pass, so the text that fills one is never read for others.
 */
export async function implementerPrompt(
  input: ImplementerInput,
): Promise<string> {
  template ??= readFile(
    new URL("../prompts/implementer.md", import.meta.url),
    "utf8",
  );
  const values: Readonly<Record<string, string>> = {
    featureTitle: input.feature.title,
    featureDescription: input.feature.description,
    drainedStories: drainedStories(input.drainedStories),
    storyTitle: input.story.title,
    storyText: input.story.text,
  };
  return (await template).replaceAll(
    PLACEHOLDER,
    (placeholder: string, name: string) => {
      const value = values[name];
      if (value === undefined) {
        throw new Error(
          `The implementer's prompt has ${placeholder}, which drain doesn't fill.`,
        );
      }
      return value;
    },
  );
}

function drainedStories(stories: ImplementerInput["drainedStories"]): string {
  if (stories.length === 0) return "None yet.";
  return stories
    .map(({ title, summary }) => `## ${title}\n\n${summary}`)
    .join("\n\n");
}
