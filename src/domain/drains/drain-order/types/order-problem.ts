import type { Story } from "../../../work/story/story.ts";

/** Why a feature's stories can't be put in a drain order. */
export type OrderProblem =
  | {
      readonly kind: "duplicate-id" | "duplicate-number" | "cycle";
      readonly stories: readonly Story[];
    }
  | {
      readonly kind: "unknown-dependency";
      readonly story: Story;
      readonly dependency: string;
    };
