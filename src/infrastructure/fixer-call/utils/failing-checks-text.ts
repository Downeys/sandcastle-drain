import type { CheckRun } from "../../../domain/checks/check-run/check-run.ts";
import { outputText } from "../../filled-template/output-text.ts";

/**
 * Each failing check run, for the fixer: its check's name and command, its
 * exit code, and its output, cut to its last 20,000 characters, which says
 * when it was cut.
 */
export function failingChecksText(runs: readonly CheckRun[]): string {
  return runs.map(failingCheckText).join("\n\n");
}

function failingCheckText({ check, outcome, output }: CheckRun): string {
  if (outcome.kind !== "failed") {
    throw new Error(
      `drain told the fixer that the check ${check.name} fails, and it passed.`,
    );
  }
  return [
    `<failing-check name="${check.name}">`,
    `<command>\n${check.command}\n</command>`,
    "",
    outputText(`It exited ${outcome.exitCode}`, output),
    "</failing-check>",
  ].join("\n");
}
