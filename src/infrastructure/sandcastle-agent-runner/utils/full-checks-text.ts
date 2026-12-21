import type { CheckRun } from "../../../domain/checks/check-run/check-run.ts";
import { outputText } from "../../filled-template/output-text.ts";

/**
 * The latest run of each full check, for a lens: its check's name and
 * command, how it ended, and its output, cut to its last 20,000 characters
 * as the fixer's is.
 */
export function fullChecksText(runs: readonly CheckRun[]): string {
  if (runs.length === 0) return "This repository has no full checks.";
  return runs
    .map(({ check, outcome, output }) =>
      [
        `<check name="${check.name}">`,
        `<command>\n${check.command}\n</command>`,
        "",
        outputText(
          outcome.kind === "passed"
            ? "It passed"
            : `It exited ${outcome.exitCode}`,
          output,
        ),
        "</check>",
      ].join("\n"),
    )
    .join("\n\n");
}
