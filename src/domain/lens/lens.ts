import type { LENSES } from "./constants/lenses.ts";

/** A lens (GLOSSARY.md), by its name in the config, such as `security`. */
export type Lens = (typeof LENSES)[number];
