import type { Story } from "../../../work/story/story.ts";
import type { OrderProblem } from "./order-problem.ts";

/** A feature's stories in drain order, or why they can't be put in one. */
export type DrainOrderResult =
  | { readonly kind: "ordered"; readonly stories: readonly Story[] }
  | {
      readonly kind: "unorderable";
      readonly problems: readonly OrderProblem[];
    };
