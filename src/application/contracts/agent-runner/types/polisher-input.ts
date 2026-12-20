import type { Changes } from "../../../../domain/review/changes/changes.ts";
import type { Check } from "../../../../domain/checks/check/check.ts";
import type { Finding } from "../../../../domain/review/finding/finding.ts";
import type { StoryOrFeature } from "./story-or-feature.ts";

/**
 * What the polisher is told about the findings it resolves, for a story or
 * the feature review (ADR 0005).
 */
export type PolisherInput = StoryOrFeature & {
  /** The findings that triage routed to the polisher, in triage's order. */
  readonly findings: readonly Finding[];
  /**
   * The story's changes since it left the feature branch, or the feature's
   * since it left main: the bounds of its work.
   */
  readonly changes: Changes;
  /** The target repo's fast checks, to run while it works, in order. */
  readonly fastChecks: readonly Check[];
};
