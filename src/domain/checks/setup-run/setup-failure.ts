/** The most of a failed setup's output that its reason keeps. */
const SETUP_OUTPUT_LENGTH = 300;

/**
 * Why a run whose setup failed needs a human: the exit code, and the last
 * lines of the setup's output, on one line and cut to their last 300
 * characters.
 */
export function setupFailure(exitCode: number, output: string): string {
  const said = output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join(" ");
  if (said === "") return `its setup failed (exit ${exitCode}), with no output`;
  const tail =
    said.length <= SETUP_OUTPUT_LENGTH
      ? said
      : `…${said.slice(-(SETUP_OUTPUT_LENGTH - 1))}`;
  return `its setup failed (exit ${exitCode}): ${tail}`;
}
