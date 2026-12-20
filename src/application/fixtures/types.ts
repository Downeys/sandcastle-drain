import type { Check } from "../../domain/checks/check/check.ts";

/** A check named `types`, which typechecks. */
export const TYPES: Check = { name: "types", command: "npm run typecheck" };
