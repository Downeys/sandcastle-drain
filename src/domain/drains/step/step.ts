import type { Lens } from "../../agents/lens/lens.ts";

/**
 * A stage of a story run (GLOSSARY.md) whose agent calls an agent makes:
 * the implementer, the fixer, the polisher, or a lens.
 */
export type Step = "implementer" | "fixer" | "polisher" | Lens;
