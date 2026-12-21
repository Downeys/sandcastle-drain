/** The most of an error's message that a failed agent call's reason keeps. */
const REASON_LENGTH = 300;

/** A message on one line, cut short if it's long. */
export function oneLine(message: string): string {
  const line = message.replaceAll(/\s+/g, " ").trim();
  return line.length <= REASON_LENGTH
    ? line
    : `${line.slice(0, REASON_LENGTH - 1)}…`;
}
