import type { Changes } from "../../../../domain/changes/changes.ts";
import type { Check } from "../../../../domain/check/check.ts";
import type { Finding } from "../../../../domain/finding/finding.ts";
import type { Story } from "../../../../domain/story/story.ts";

/** What the polisher is told about the findings it resolves (ADR 0005). */
export type PolisherInput = {
  /** The story whose work is on the story branch. */
  readonly story: Story;
  /** The findings that triage routed to the polisher, in triage's order. */
  readonly findings: readonly Finding[];
  /** The story branch's changes that the lenses reviewed. */
  readonly changes: Changes;
  /** The target repo's fast checks, to run while it works, in order. */
  readonly fastChecks: readonly Check[];
};
