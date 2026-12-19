import type { Lens } from "../lens/lens.ts";

/**
 * A stage of a story run (GLOSSARY.md) whose agent calls an agent makes:
 * the implementer, the fixer, or a lens. Later stories add the polisher.
 */
export type Step = "implementer" | "fixer" | Lens;
