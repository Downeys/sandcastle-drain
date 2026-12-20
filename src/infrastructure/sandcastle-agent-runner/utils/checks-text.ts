import type { Check } from "../../../domain/checks/check/check.ts";

/**
 * Checks as a Markdown list, each by its name with its command. A command
 * of several lines, or with a backtick, goes in a block of its own.
 */
export function checksText(checks: readonly Check[]): string {
  const inline = checks.every(({ command }) => !/[\n`]/u.test(command));
  return checks
    .map(({ name, command }) =>
      /[\n`]/u.test(command)
        ? `- \`${name}\`:\n\n  \`\`\`sh\n${command.replaceAll(/^/gmu, "  ")}\n  \`\`\``
        : `- \`${name}\`: \`${command}\``,
    )
    .join(inline ? "\n" : "\n\n");
}
