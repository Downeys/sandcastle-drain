import type { CheckRun } from "../../../domain/checks/check-run/check-run.ts";
import type { NeedsHuman } from "../../../domain/drains/needs-human/needs-human.ts";

/**
 * What a fix loop (GLOSSARY.md) came to: green, with the latest run of each
 * full check, which all passed, or why the story needs a human. A review
 * loop comes to its last fix loop's outcome.
 */
export type FixLoopOutcome =
  { readonly kind: "green"; readonly latest: readonly CheckRun[] } | NeedsHuman;
