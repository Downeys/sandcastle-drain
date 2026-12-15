import type { LedgerLine } from "../../../domain/ledger-line/ledger-line.ts";
import type { Ledger } from "../../contracts/ledger/ledger.ts";
import type { DrainFeatureEvent } from "../types/drain-feature-event.ts";

/**
 * A subscriber to a drain's events that records a line in the ledger for
 * each agent call (ADR 0008). It hears each event without holding the drain
 * up: a write runs on its own, and a write that fails, or throws, becomes a
 * `ledger-not-written` event for `onEvent`. `settled` waits for every write
 * still running.
 */
export function ledgerSubscriber(
  ledger: Ledger,
  drain: {
    /** The drain's id. */
    readonly drain: string;
    /** The feature's slug. */
    readonly feature: string;
    /** The drain's experiment label (GLOSSARY.md), or `""`. */
    readonly label: string;
  },
  onEvent: (event: DrainFeatureEvent) => void,
): {
  readonly hear: (event: DrainFeatureEvent) => void;
  readonly settled: () => Promise<void>;
} {
  const writes = new Set<Promise<void>>();
  return {
    hear: (event) => {
      if (event.kind !== "agent-call-ended") return;
      const { story, step } = event;
      const write = ledger
        .record(lineOf(event, drain))
        .then(
          (written) =>
            written.kind === "unwritable" ? written.reason : undefined,
          (error: unknown) =>
            error instanceof Error ? error.message : String(error),
        )
        .then((reason) => {
          writes.delete(write);
          if (reason !== undefined) {
            onEvent({ kind: "ledger-not-written", story, step, reason });
          }
        });
      writes.add(write);
    },
    settled: async () => {
      await Promise.all(writes);
    },
  };
}

/** An agent call's ledger line, with `null` for each figure it didn't report. */
function lineOf(
  {
    story,
    step,
    settings,
    call,
  }: Extract<DrainFeatureEvent, { kind: "agent-call-ended" }>,
  { drain, feature, label }: Parameters<typeof ledgerSubscriber>[1],
): LedgerLine {
  return {
    kind: "agent-call",
    drain,
    feature,
    story: story.id,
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
  };
}
