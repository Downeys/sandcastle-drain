import * as z from "zod";
import { CATEGORIES } from "../../../domain/review/category/constants/categories.ts";
import { DISPOSITION_OUTCOMES } from "../../../domain/review/disposition/constants/disposition-outcomes.ts";
import { EVIDENCE_SOURCES } from "../../../domain/review/finding/constants/evidence-sources.ts";
import type { Finding } from "../../../domain/review/finding/finding.ts";
import type { ImplementerResult } from "../../../domain/agents/implementer-result/implementer-result.ts";
import { LENSES } from "../../../domain/agents/lens/constants/lenses.ts";
import type { PolisherResult } from "../../../domain/agents/polisher-result/polisher-result.ts";
import type { StoryRun } from "../../../domain/drains/story-run/story-run.ts";
import type { CompletedStep } from "../../../domain/drains/story-run/types/completed-step.ts";
import type { StoryRunOutcome } from "../../../domain/drains/story-run-outcome/story-run-outcome.ts";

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

const finding = z
  .object({
    id: z.string(),
    lens: z.enum(LENSES),
    category: z.enum(CATEGORIES),
    summary: z.string(),
    file: z.string().nullable(),
    lines: z.string().nullable(),
    evidence: z
      .object({ source: z.enum(EVIDENCE_SOURCES), quote: z.string() })
      .nullable(),
    suggestedFix: z.string(),
  })
  .transform(({ file, lines, evidence, ...rest }): Finding => ({
    ...rest,
    ...(file === null ? {} : { file }),
    ...(lines === null ? {} : { lines }),
    ...(evidence === null ? {} : { evidence }),
  }));

const lensResult = z.object({
  findings: z.array(finding),
  earlier: z.array(z.object({ id: z.string(), resolved: z.boolean() })),
});

const polisherResult = z
  .object({
    dispositions: z.array(
      z.object({
        findingId: z.string(),
        outcome: z.enum(DISPOSITION_OUTCOMES),
        reason: z.string(),
      }),
    ),
    subject: z.string().nullable(),
  })
  .transform(({ subject, ...result }): PolisherResult => ({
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
  z
    .object({
      kind: z.literal("rate-limited"),
      limit: z.object({ window: z.string(), resetsAt: z.string() }).nullable(),
      commits,
      session: z.string().nullable(),
    })
    .transform(({ limit, session, ...outcome }) => ({
      ...outcome,
      ...(limit === null ? {} : { limit }),
      ...(session === null ? {} : { session }),
    })),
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
    z.object({
      step: z.literal("review-round"),
      round: z.int().positive(),
      head: z.string(),
      sandboxHead: z.string(),
      lenses: z.array(
        z
          .object({
            lens: z.enum(LENSES),
            session: z.string().nullable(),
            outcome: agentCallOutcome(lensResult),
          })
          .transform(({ session, ...rest }) => ({
            ...rest,
            ...(session === null ? {} : { session }),
          })),
      ),
      polisher: z.array(finding),
      deferred: z.array(finding),
      dropped: z.array(
        z.object({ finding, because: z.enum(["no-evidence", "suggestion"]) }),
      ),
      reopened: z.array(finding),
    }),
    z.object({
      step: z.literal("polisher"),
      round: z.int().positive(),
      session: z.string().nullable(),
      outcome: agentCallOutcome(polisherResult),
      declined: z.array(z.object({ finding, reason: z.string() })),
    }),
  ])
  .transform((step): CompletedStep => {
    switch (step.step) {
      case "implementer":
      case "fixer":
      case "polisher": {
        const { session, ...rest } = step;
        return { ...rest, ...(session === null ? {} : { session }) };
      }
      case "full-checks": {
        const { fingerprint, ...rest } = step;
        return { ...rest, ...(fingerprint === null ? {} : { fingerprint }) };
      }
      case "review-round":
        return step;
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
