import type { CheckRun } from "../../../domain/check-run/check-run.ts";

/** How much of a failing check's output the fixer is shown: its tail. */
const OUTPUT_LENGTH = 20_000;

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
    outputText(outcome.exitCode, output),
    "</failing-check>",
  ].join("\n");
}

/** What a failing check exited with and printed. */
function outputText(exitCode: number, output: string): string {
  if (output === "") return `It exited ${exitCode}, and printed nothing.`;
  let shown = output;
  let cut = false;
  if (output.length > OUTPUT_LENGTH) {
    shown = output.slice(-OUTPUT_LENGTH);
    cut = true;
    // Never start on the second half of a character.
    const first = shown.charCodeAt(0);
    if (first >= 0xdc_00 && first <= 0xdf_ff) shown = shown.slice(1);
  }
  const said = cut
    ? `It exited ${exitCode}. Its output, cut to its last ${OUTPUT_LENGTH.toLocaleString("en-US")} characters:`
    : `It exited ${exitCode}. Its output:`;
  const ending = shown.endsWith("\n") ? "" : "\n";
  return `${said}\n\n<output>\n${shown}${ending}</output>`;
}
