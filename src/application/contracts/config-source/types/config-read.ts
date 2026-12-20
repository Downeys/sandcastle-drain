import type { Config } from "../../../../domain/work/config/config.ts";
import type { Problem } from "../../../types/problem.ts";

/** A config a config source read, or the problems that stopped it. */
export type ConfigRead =
  | { readonly kind: "read"; readonly config: Config }
  | { readonly kind: "unreadable"; readonly problems: readonly Problem[] };
