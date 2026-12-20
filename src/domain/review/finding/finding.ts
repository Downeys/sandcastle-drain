import type { Category } from "../category/category.ts";
import type { Lens } from "../../agents/lens/lens.ts";
import type { Evidence } from "./types/evidence.ts";

/** One problem a lens reports (GLOSSARY.md, ADR 0005). */
export type Finding = {
  /**
   * drain's id for it, the lens's name and its number, such as
   * `security-2`, unique in its story run.
   */
  readonly id: string;
  /** The lens that reported it. */
  readonly lens: Lens;
  readonly category: Category;
  /** The problem, in a sentence. */
  readonly summary: string;
  /**
   * The file it's about, as a POSIX path from the repo's root, if it's about
   * one.
   */
  readonly file?: string;
  /** The lines of the file it's about, such as `12-18`, if it names them. */
  readonly lines?: string;
  /** What it cites to prove it. Triage drops a finding without any. */
  readonly evidence?: Evidence;
  /** How the lens would fix it, or `""`. */
  readonly suggestedFix: string;
};
