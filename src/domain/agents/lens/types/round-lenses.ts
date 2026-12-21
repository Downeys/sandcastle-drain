import type { Lens } from "../lens.ts";
import type { NotApplicableLens } from "./not-applicable-lens.ts";

/**
 * The config's lenses that review in one review round, in the config's
 * order, and its other lenses, each with why it doesn't.
 */
export type RoundLenses = {
  readonly applying: readonly Lens[];
  readonly notApplicable: readonly NotApplicableLens[];
};
