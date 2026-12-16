import type { ImplementerInput } from "../../../application/contracts/agent-runner/types/implementer-input.ts";
import type { Check } from "../../../domain/check/check.ts";
import { filledTemplate } from "./filled-template.ts";

/**
 * The implementer's prompt: its template, `prompts/implementer.md`, with the
 * feature, the story, the drained stories and the fast checks filled in.
 */
export async function implementerPrompt(
  input: ImplementerInput,
): Promise<string> {
  return filledTemplate("implementer", {
    featureTitle: input.feature.title,
    featureDescription: input.feature.description,
    drainedStories: drainedStories(input.drainedStories),
    storyTitle: input.story.title,
    storyText: input.story.text,
    fastChecks:
      input.fastChecks.length === 0
        ? "This repository names no fast checks. Run the tests that cover your change."
        : checksText(input.fastChecks),
  });
}

function drainedStories(stories: ImplementerInput["drainedStories"]): string {
  if (stories.length === 0) return "None yet.";
  return stories
    .map(({ title, summary }) => `## ${title}\n\n${summary}`)
    .join("\n\n");
}

/**
 * Checks as a Markdown list, each by its name with its command. A command
 * of several lines, or with a backtick, goes in a block of its own.
 */
function checksText(checks: readonly Check[]): string {
  const inline = checks.every(({ command }) => !/[\n`]/u.test(command));
  return checks
    .map(({ name, command }) =>
      /[\n`]/u.test(command)
        ? `- \`${name}\`:\n\n  \`\`\`sh\n${command.replaceAll(/^/gmu, "  ")}\n  \`\`\``
        : `- \`${name}\`: \`${command}\``,
    )
    .join(inline ? "\n" : "\n\n");
}
