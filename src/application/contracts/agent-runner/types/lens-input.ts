import type { Changes } from "../../../../domain/review/changes/changes.ts";
import type { CheckRun } from "../../../../domain/checks/check-run/check-run.ts";
import type { EarlierFinding } from "../../../../domain/review/earlier-finding/earlier-finding.ts";
import type { StoryOrFeature } from "./story-or-feature.ts";

/**
 * What a lens is told about the story it reviews, or the feature in the
 * feature review (ADR 0005).
 */
export type LensInput = StoryOrFeature & {
  /**
   * Which review round: 1 for the story's first, then each re-review. The
   * feature review has round 1 alone.
   */
  readonly round: number;
  /**
   * The changes the lens reviews: in round 1 the story branch's changes since
   * it left the feature branch, or the feature's since it left main, and in
   * a re-review those since the previous round. Their `base` is a commit the
   * sandbox has: in a re-review the previous round's `sandboxHead`, since the
   * host's commit ids differ from the sandbox's. Their `head` is the
   * branch's tip on the host.
   */
  readonly changes: Changes;
  /**
   * The latest round's full check runs, which all passed, in order: in the
   * feature review, those of the last story the drain drained.
   */
  readonly fullChecks: readonly CheckRun[];
  /**
   * The number of the lens's first finding in this round: 1 plus every
   * finding it returned in earlier rounds, so its ids stay unique in the
   * story run.
   */
  readonly numberFrom: number;
  /**
   * The lens's findings that the previous round sent to the polisher, newly
   * routed or reopened, each with the polisher's disposition. Its result's
   * `previous` answers each exactly once. None in round 1.
   */
  readonly earlier: readonly EarlierFinding[];
};
