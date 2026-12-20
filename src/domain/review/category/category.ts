import type { CATEGORIES } from "./constants/categories.ts";

/**
 * A finding's category (GLOSSARY.md), which decides where triage routes it
 * (ADR 0005).
 */
export type Category = (typeof CATEGORIES)[number];
