import type { Lens } from "../lens/lens.ts";

/**
 * An agent step (GLOSSARY.md): a step of a story run, or of the feature
 * review, that one agent does: the implementer, the fixer, the polisher, or
 * a lens. Each has its own step settings.
 */
export type AgentStep = "implementer" | "fixer" | "polisher" | Lens;
