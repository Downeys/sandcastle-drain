import type { Feature } from "../../../../domain/work/feature/feature.ts";
import type { Problem } from "../../../types/problem.ts";

/** A feature a tracker read, or the problems that stopped it. */
export type FeatureRead =
  | { readonly kind: "read"; readonly feature: Feature }
  | { readonly kind: "unreadable"; readonly problems: readonly Problem[] };
