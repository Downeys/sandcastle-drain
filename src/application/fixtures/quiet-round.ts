import type { StoryHeading } from "../../domain/work/story/types/story-heading.ts";
import { DEFAULT_STEPS } from "../../domain/work/config/constants/default-steps.ts";
import type { DrainFeatureEvent } from "../drain-feature/types/drain-feature-event.ts";
import { QUIET_LENSES } from "./quiet-lenses.ts";

/**
 * A quiet review round under the fake config's defaults, a story's or the
 * feature review's, whose lenses all find nothing, as a test that checks
 * every call, event, save or ledger line sees it. Its lenses' agent calls
 * are the sandbox's runs `from` to `from + 2`.
 */
export function quietRound({
  heading,
  sandbox,
  from,
  uiUx,
  head,
}: {
  /** The story's heading, or `null` for the feature review. */
  readonly heading: StoryHeading | null;
  /** The sandbox's id, which names its transcripts. */
  readonly sandbox: string;
  readonly from: number;
  /** Why UI/UX doesn't review. */
  readonly uiUx: "no-ui-globs" | "not-in-feature-review";
  /** The tip the round reviewed, as the saved step holds it, or a matcher. */
  readonly head: unknown;
}): {
  /** The fake agent runner's calls, by their kind. */
  readonly calls: readonly string[];
  /** The round's events, all but its agent calls'. */
  readonly events: readonly DrainFeatureEvent[];
  /** Its lenses' step events and agent calls' events, as `<kind> <step>`. */
  readonly steps: readonly string[];
  /** Its agent calls' ledger lines, as `<step> <transcript>`. */
  readonly transcripts: readonly string[];
  /** The step it saves. */
  readonly step: unknown;
} {
  const nothing = {
    kind: "returned",
    result: { findings: [], previous: [] },
    commits: 0,
  } as const;
  const routed = { polisher: [], deferred: [], dropped: [] };
  return {
    calls: [
      "lens-copies-added",
      ...QUIET_LENSES.map(() => "lens-ran"),
      "lens-copies-removed",
    ],
    events: [
      {
        kind: "review-round-started",
        story: heading,
        round: 1,
        lenses: QUIET_LENSES,
        notApplicable: [{ lens: "ui-ux", because: uiUx }],
      },
      ...QUIET_LENSES.map((lens): DrainFeatureEvent => ({
        kind: "step-started",
        story: heading,
        step: lens,
        settings: DEFAULT_STEPS.lenses[lens],
      })),
      ...QUIET_LENSES.map((lens): DrainFeatureEvent => ({
        kind: "step-ended",
        story: heading,
        step: lens,
        call: nothing,
      })),
      {
        kind: "review-round-ended",
        story: heading,
        round: 1,
        triage: routed,
        reopened: [],
      },
    ],
    steps: ["step-started", "agent-call-ended", "step-ended"].flatMap((kind) =>
      QUIET_LENSES.map((lens) => `${kind} ${lens}`),
    ),
    transcripts: QUIET_LENSES.map(
      (lens, index) =>
        `${lens} ${sandbox}/${from + index}-${lens}.transcript.jsonl`,
    ),
    step: {
      step: "review-round",
      round: 1,
      head,
      sandboxHead: `sandbox-head-${sandbox}-1`,
      lenses: QUIET_LENSES.map((lens) => ({
        lens,
        outcome: nothing,
        session: `lens-session-${sandbox}-${lens}`,
      })),
      ...routed,
      reopened: [],
    },
  };
}
