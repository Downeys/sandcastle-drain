import type { StoryHeading } from "../../domain/work/story/types/story-heading.ts";
import { failureFingerprintOf } from "../../domain/checks/failure-fingerprint/failure-fingerprint-of.ts";
import type { LedgerLine } from "../../domain/accounting/ledger-line/ledger-line.ts";
import type { Ledger } from "../contracts/ledger/ledger.ts";
import type { DrainFeatureEvent } from "../drain-feature/types/drain-feature-event.ts";

/** What a drain's ledger lines all hold. */
type DrainFields = {
  /** The drain's id. */
  readonly drain: string;
  /** The feature's slug. */
  readonly feature: string;
  /** The drain's experiment label (GLOSSARY.md), or `""`. */
  readonly label: string;
};

/**
 * A subscriber to a drain's events that records a line in the ledger for
 * each agent call and each check run (ADR 0008). It hears each event without
 * holding the drain up: a write runs on its own, and a write that fails, or
 * throws, becomes a `ledger-not-written` event for `onEvent`. `settled` waits
 * for every write still running. `lines` gives every line it made, in order,
 * whether or not the ledger wrote it, since each is a real agent call's or
 * check run's.
 */
export function ledgerSubscriber(
  ledger: Ledger,
  drain: DrainFields,
  onEvent: (event: DrainFeatureEvent) => void,
): {
  readonly hear: (event: DrainFeatureEvent) => void;
  readonly settled: () => Promise<void>;
  readonly lines: () => readonly LedgerLine[];
} {
  const writes = new Set<Promise<void>>();
  const made: LedgerLine[] = [];
  return {
    hear: (event) => {
      const recorded = recordedOf(event, drain);
      if (recorded === undefined) return;
      const { story, line, about } = recorded;
      made.push(line);
      const write = ledger
        .record(line)
        .then(
          (written) =>
            written.kind === "unwritable" ? written.reason : undefined,
          (error: unknown) =>
            error instanceof Error ? error.message : String(error),
        )
        .then((reason) => {
          writes.delete(write);
          if (reason !== undefined) {
            onEvent({ kind: "ledger-not-written", story, about, reason });
          }
        });
      writes.add(write);
    },
    settled: async () => {
      await Promise.all(writes);
    },
    lines: () => [...made],
  };
}

/**
 * The ledger line of an event that has one, and what it's about, for the
 * event that says it wasn't written.
 */
function recordedOf(
  event: DrainFeatureEvent,
  drain: DrainFields,
):
  | {
      readonly story: StoryHeading | null;
      readonly line: LedgerLine;
      readonly about: Extract<
        DrainFeatureEvent,
        { kind: "ledger-not-written" }
      >["about"];
    }
  | undefined {
  if (event.kind === "agent-call-ended") {
    return {
      story: event.story,
      line: agentCallLine(event, drain),
      about: { kind: "agent-call", step: event.step },
    };
  }
  if (event.kind === "check-run-ended") {
    return {
      story: event.story,
      line: checkRunLine(event, drain),
      about: { kind: "check-run", check: event.run.check.name },
    };
  }
  return undefined;
}

/** An agent call's ledger line, with `null` for each figure it didn't report. */
function agentCallLine(
  {
    story,
    step,
    settings,
    call,
  }: Extract<DrainFeatureEvent, { kind: "agent-call-ended" }>,
  { drain, feature, label }: DrainFields,
): LedgerLine {
  return {
    kind: "agent-call",
    drain,
    feature,
    story: story?.id ?? null,
    step,
    model: settings.model,
    effort: settings.effort,
    label,
    startedAt: call.startedAt,
    durationMs: call.durationMs,
    tokens: call.tokens ?? null,
    costUsd: call.costUsd ?? null,
    costBasis: "list",
    turns: call.turns ?? null,
    compactions: call.compactions,
    outcome: call.outcome.kind,
    terminalReason: call.terminalReason ?? null,
    transcript: call.transcript,
    leftovers: call.leftovers ?? null,
  };
}

/**
 * A check run's ledger line, with the check's own part of the failure
 * fingerprint, or `null` once it passes.
 */
function checkRunLine(
  { story, run }: Extract<DrainFeatureEvent, { kind: "check-run-ended" }>,
  { drain, feature, label }: DrainFields,
): LedgerLine {
  const failed = failureFingerprintOf([run])?.[0];
  return {
    kind: "check-run",
    drain,
    feature,
    story: story?.id ?? null,
    check: run.check.name,
    tier: run.tier,
    label,
    startedAt: run.startedAt,
    durationMs: run.durationMs,
    outcome: run.outcome.kind,
    exitCode: run.outcome.kind === "failed" ? run.outcome.exitCode : 0,
    fingerprint: failed === undefined ? null : [...failed.failures],
    output: run.log,
  };
}
