import type { Flags } from "./flags.ts";

/** An agent call's flags, or why the stub refuses them. */
export type ParsedFlags =
  | { readonly kind: "flags"; readonly flags: Flags }
  | { readonly kind: "wrong"; readonly reason: string };
