import type { StorySandbox } from "./story-sandbox.ts";

/** A story's sandbox, or why it didn't open. */
export type SandboxOpening =
  | { readonly kind: "opened"; readonly sandbox: StorySandbox }
  | { readonly kind: "unavailable"; readonly reason: string };
