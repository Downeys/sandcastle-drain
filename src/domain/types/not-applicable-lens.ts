import type { Lens } from "../lens/lens.ts";

/**
 * A lens the config lists that doesn't review a story in a round, or the
 * feature in the feature review, and why.
 */
export type NotApplicableLens = {
  readonly lens: Lens;
  /**
   * `no-ui-globs`: the config names no UI globs. `no-ui-file-changed`: no
   * file the story changed matches them. `nothing-routed`: in a re-review,
   * none of the lens's findings went to the polisher in the previous round.
   * `not-in-feature-review`: the feature review has no UI/UX lens.
   */
  readonly because:
    | "no-ui-globs"
    | "no-ui-file-changed"
    | "nothing-routed"
    | "not-in-feature-review";
};
