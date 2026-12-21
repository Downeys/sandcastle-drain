import type { FailureFingerprint } from "../failure-fingerprint/failure-fingerprint.ts";
import { FIXER_RUNS } from "./constants/fixer-runs.ts";
import type { NeedsHuman } from "../../drains/needs-human/needs-human.ts";

/**
 * What the fix loop (GLOSSARY.md) does once the full checks have run
 * (ADR 0004): the story is green when they pass, or else the fixer runs
 * again, unless its last run left them failing as they failed before it, or
 * it has run `FIXER_RUNS` times. Then the story needs a human.
 */
export function afterFullChecks({
  fixerRuns,
  previous,
  latest,
}: {
  /** How many times the fixer has run in this fix loop. */
  readonly fixerRuns: number;
  /** The full checks' failure fingerprint the round before, if they failed. */
  readonly previous?: FailureFingerprint;
  /** The full checks' failure fingerprint now, if they failed. */
  readonly latest?: FailureFingerprint;
}): { readonly kind: "green" } | { readonly kind: "fix" } | NeedsHuman {
  if (latest === undefined) return { kind: "green" };
  const failing = listed(latest.map(({ check }) => check));
  if (previous !== undefined && sameFingerprint(previous, latest)) {
    return {
      kind: "needs-human",
      reason: `the fixer's run ${fixerRuns} left the full checks failing the same way: ${failing}`,
    };
  }
  if (fixerRuns >= FIXER_RUNS) {
    return {
      kind: "needs-human",
      reason: `the full checks still fail after the fixer's ${FIXER_RUNS} runs: ${failing}`,
    };
  }
  return { kind: "fix" };
}

function sameFingerprint(
  a: FailureFingerprint,
  b: FailureFingerprint,
): boolean {
  return (
    a.length === b.length &&
    a.every((check, index) => {
      const other = b[index];
      return (
        other !== undefined &&
        check.check === other.check &&
        check.exitCode === other.exitCode &&
        check.failures.length === other.failures.length &&
        check.failures.every((line, at) => line === other.failures[at])
      );
    })
  );
}

/** Names as a list in a sentence, such as `lint, types and tests`. */
function listed(names: readonly string[]): string {
  const last = names.at(-1) ?? "";
  return names.length < 2
    ? last
    : `${names.slice(0, -1).join(", ")} and ${last}`;
}
