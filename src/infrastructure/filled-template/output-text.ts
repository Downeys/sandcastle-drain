/** How much of a check's output an agent is shown: its tail. */
const OUTPUT_LENGTH = 20_000;

/**
 * A check run's output for an agent's prompt, after `ended`, a sentence
 * without its full stop that says how the run ended, such as "It exited 1".
 * The output is cut to its last 20,000 characters, and the text says when
 * it was cut.
 */
export function outputText(ended: string, output: string): string {
  if (output === "") return `${ended}, and printed nothing.`;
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
    ? `${ended}. Its output, cut to its last ${OUTPUT_LENGTH.toLocaleString("en-US")} characters:`
    : `${ended}. Its output:`;
  const ending = shown.endsWith("\n") ? "" : "\n";
  return `${said}\n\n<output>\n${shown}${ending}</output>`;
}
