import * as z from "zod";
import type { ImplementerResult } from "../../../domain/implementer-result/implementer-result.ts";
import type { StoryRun } from "../../../domain/story-run/story-run.ts";
import type { CompletedStep } from "../../../domain/story-run/types/completed-step.ts";
import type { StoryRunOutcome } from "../../../domain/story-run-outcome/story-run-outcome.ts";

const implementerResult = z
  .object({
    outcome: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("done") }),
      z.object({ kind: z.literal("needs-human"), question: z.string() }),
      z.object({
        kind: z.literal("split-proposed"),
        stories: z.array(
          z.object({
            title: z.string(),
            acceptanceCriteria: z.array(z.string()),
          }),
        ),
      }),
    ]),
    criteria: z.array(
      z.object({
        criterion: z.string(),
        met: z.boolean(),
        evidence: z.string(),
      }),
    ),
    summary: z.string(),
    subject: z.string().nullable(),
  })
  .transform(({ subject, ...result }): ImplementerResult => ({
    ...result,
    ...(subject === null ? {} : { subject }),
  }));

const commits = z.int().nonnegative();

/**
 * An agent call's outcome, other than `returned`, which is the same for
 * every step's agent calls.
 */
const OTHER_OUTCOMES = [
  z.object({ kind: z.literal("failed"), reason: z.string() }),
  z
    .object({
      kind: z.literal("ended-early"),
      terminalReason: z.string(),
      detail: z.string().nullable(),
    })
    .transform(({ detail, ...outcome }) => ({
      ...outcome,
      ...(detail === null ? {} : { detail }),
    })),
  z.object({
    kind: z.literal("no-result"),
    problem: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("missing") }),
      z.object({
        kind: z.enum(["invalid-json", "fails-schema"]),
        detail: z.string(),
        block: z.string(),
      }),
    ]),
    commits,
    session: z.string(),
  }),
  z.object({ kind: z.literal("out-of-step"), reason: z.string() }),
] as const;

/** An agent call's outcome, whose structured result `result` reads. */
function agentCallOutcome<R extends z.ZodType>(result: R) {
  return z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("returned"), result, commits }),
    ...OTHER_OUTCOMES,
  ]);
}

const checkOutcome = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("passed") }),
  z.object({ kind: z.literal("failed"), exitCode: z.int() }),
]);

const failureFingerprint = z.array(
  z.object({
    check: z.string(),
    exitCode: z.int(),
    failures: z.array(z.string()),
  }),
);

const completedStep = z
  .discriminatedUnion("step", [
    z.object({
      step: z.literal("implementer"),
      session: z.string().nullable(),
      outcome: agentCallOutcome(implementerResult),
    }),
    z.object({
      step: z.literal("full-checks"),
      round: z.int().nonnegative(),
      checks: z.array(z.object({ check: z.string(), outcome: checkOutcome })),
      fingerprint: failureFingerprint.nullable(),
    }),
    z.object({
      step: z.literal("fixer"),
      round: z.int().positive(),
      session: z.string().nullable(),
      outcome: agentCallOutcome(z.null()),
    }),
  ])
  .transform((step): CompletedStep => {
    switch (step.step) {
      case "implementer":
      case "fixer": {
        const { session, ...rest } = step;
        return { ...rest, ...(session === null ? {} : { session }) };
      }
      case "full-checks": {
        const { fingerprint, ...rest } = step;
        return { ...rest, ...(fingerprint === null ? {} : { fingerprint }) };
      }
      default:
        throw new Error(
          `A step of an unknown kind: ${JSON.stringify(step satisfies never)}`,
        );
    }
  });

const storyRunOutcome = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("drained"),
      summary: z.string(),
      subject: z.string().nullable(),
    }),
    z.object({ kind: z.literal("needs-human"), reason: z.string() }),
  ])
  .transform((outcome): StoryRunOutcome => {
    if (outcome.kind !== "drained") return outcome;
    const { subject, ...rest } = outcome;
    return { ...rest, ...(subject === null ? {} : { subject }) };
  });

/**
 * A story run's file, `story-runs/<feature>/<story>/<n>.json` in the runs
 * folder (ADR 0004), read into the Domain's shape. The file has every key,
 * with `null` for a value the story run doesn't have, as the ledger does
 * (ADR 0008). Keys the schema doesn't know are dropped.
 */
export const STORY_RUN_FILE_SCHEMA = z
  .object({
    feature: z.string(),
    story: z.string(),
    number: z.int().positive(),
    storyBranch: z.string(),
    steps: z.array(completedStep),
    outcome: storyRunOutcome.nullable(),
  })
  .transform(({ outcome, ...storyRun }): StoryRun => ({
    ...storyRun,
    ...(outcome === null ? {} : { outcome }),
  }));
