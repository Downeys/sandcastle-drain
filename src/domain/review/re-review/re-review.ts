import type { Finding } from "../finding/finding.ts";
import type { Lens } from "../../agents/lens/lens.ts";
import type { NotApplicableLens } from "../../agents/lens/types/not-applicable-lens.ts";
import { RE_REVIEWS } from "./constants/re-reviews.ts";

/**
 * Whether a story's review goes on after a polish and its fix loop, and with
 * which lenses (ADR 0004): a re-review (GLOSSARY.md) re-runs the conventions
 * and security lenses, and any other lens one of whose findings went to the
 * polisher in the previous round, in the config's order. Every other lens of
 * the config doesn't re-run. The UI globs aren't checked again: a lens with a
 * finding for the polisher applied in the round before.
 *
 * The review ends once the story has had its `RE_REVIEWS` re-reviews, or
 * when no lens would re-run.
 */
export function reReview({
  lenses,
  previous: { round, routed },
}: {
  /** The config's lenses. */
  readonly lenses: readonly Lens[];
  readonly previous: {
    /** The previous round's number, counting from 1. */
    readonly round: number;
    /**
     * What the previous round sent to the polisher: the findings triage
     * routed to it, and the reopened ones.
     */
    readonly routed: readonly Finding[];
  };
}):
  | { readonly kind: "reviewed" }
  | {
      readonly kind: "re-review";
      /** The re-review's round. */
      readonly round: number;
      readonly applying: readonly Lens[];
      readonly notApplicable: readonly NotApplicableLens[];
    } {
  if (round >= 1 + RE_REVIEWS) return { kind: "reviewed" };
  const applying: Lens[] = [];
  const notApplicable: NotApplicableLens[] = [];
  for (const lens of lenses) {
    if (
      lens === "conventions" ||
      lens === "security" ||
      routed.some((finding) => finding.lens === lens)
    ) {
      applying.push(lens);
    } else {
      notApplicable.push({ lens, because: "nothing-routed" });
    }
  }
  if (applying.length === 0) return { kind: "reviewed" };
  return { kind: "re-review", round: round + 1, applying, notApplicable };
}
