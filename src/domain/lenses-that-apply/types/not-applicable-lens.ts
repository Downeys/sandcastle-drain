import type { Lens } from "../../lens/lens.ts";

/** A lens the config lists that doesn't review a story, and why. */
export type NotApplicableLens = {
  readonly lens: Lens;
  /**
   * `no-ui-globs`: the config names no UI globs. `no-ui-file-changed`: no
   * file the story changed matches them.
   */
  readonly because: "no-ui-globs" | "no-ui-file-changed";
};
