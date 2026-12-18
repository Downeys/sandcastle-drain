import type { CheckRun } from "../check-run/check-run.ts";
import type { FailureFingerprint } from "../failure-fingerprint/failure-fingerprint.ts";

/** A segment of a path: a file's or folder's name. */
const SEGMENT = String.raw`[^\s/\\:'"()[\],]+`;

/**
 * Temp folders and their first segment, which is named afresh on every run:
 * Windows' own, as Windows and Git for Windows write them, then macOS's, then
 * `/tmp`.
 */
const TEMP_PATHS = [
  new RegExp(
    String.raw`[A-Za-z]:[\\/](?:${SEGMENT}[\\/])*?AppData[\\/]Local[\\/]Temp[\\/]${SEGMENT}`,
    "giu",
  ),
  new RegExp(String.raw`[A-Za-z]:[\\/]Windows[\\/]Temp[\\/]${SEGMENT}`, "giu"),
  new RegExp(
    String.raw`/[A-Za-z]/(?:${SEGMENT}/)*?AppData/Local/Temp/${SEGMENT}`,
    "giu",
  ),
  new RegExp(
    String.raw`(?:/private)?/var/folders/${SEGMENT}/${SEGMENT}/T/${SEGMENT}`,
    "gu",
  ),
  new RegExp(String.raw`(?:/private)?/tmp/${SEGMENT}`, "gu"),
];

/** Times of day: an ISO time with its date, then a clock time with seconds. */
const TIMES = [
  /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?/gu,
  // Seconds required, so a file's line and column, `a.ts:12:34`, stays.
  /\b\d{2}:\d{2}:\d{2}(?:[.,]\d+)?\b/gu,
];

/** A number with a unit of time, such as `12 ms`, `1.23s` or `2 minutes`. */
const DURATION =
  /\b\d+(?:[.,]\d+)?\s?(?:ns|µs|us|ms|s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?)\b/gu;

/** A line that reports a failure, such as a test runner's or a compiler's. */
const FAILURE =
  /\b(?:\w*(?:error|exception)s?|fail|failed|failure|failures|failing|assert\w*|expected|panic(?:ked)?)\b|✖|✗|×|❌/iu;

/**
 * The failure fingerprint (GLOSSARY.md) of a round of check runs, given in
 * the order they ran, or undefined when every run passed (ADR 0004).
 *
 * Each failing check keeps the lines of its output that report a failure, or
 * every non-empty line if none does, with times, durations and temp paths
 * masked and runs of spaces collapsed, sorted and each once.
 */
export function failureFingerprintOf(
  runs: readonly CheckRun[],
): FailureFingerprint | undefined {
  const fingerprint = runs.flatMap(({ check, outcome, output }) =>
    outcome.kind === "failed"
      ? [
          {
            check: check.name,
            exitCode: outcome.exitCode,
            failures: failureLines(output),
          },
        ]
      : [],
  );
  return fingerprint.length === 0 ? undefined : fingerprint;
}

function failureLines(output: string): readonly string[] {
  const lines = output
    .split(/\r?\n/u)
    .map(masked)
    .filter((line) => line !== "");
  const failures = lines.filter((line) => FAILURE.test(line));
  return [...new Set(failures.length > 0 ? failures : lines)].toSorted();
}

/** A line with what varies from run to run masked, and its spaces collapsed. */
function masked(line: string): string {
  let text = line;
  // Temp paths first, so a time in a folder's name goes with the folder.
  for (const temp of TEMP_PATHS) text = text.replaceAll(temp, "<tmp>");
  for (const time of TIMES) text = text.replaceAll(time, "<time>");
  return text.replaceAll(DURATION, "<time>").replaceAll(/\s+/gu, " ").trim();
}
