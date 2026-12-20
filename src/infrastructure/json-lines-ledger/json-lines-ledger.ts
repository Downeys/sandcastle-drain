import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { Ledger } from "../../application/contracts/ledger/ledger.ts";
import type { LedgerWrite } from "../../application/contracts/ledger/types/ledger-write.ts";
import type { LedgerLine } from "../../domain/accounting/ledger-line/ledger-line.ts";

/**
 * A ledger in a JSON Lines file (ADR 0008), such as a drain's
 * `.sandcastle-drain/runs/<drain>/ledger.jsonl`.
 */
export class JsonLinesLedger implements Ledger {
  readonly #file: string;
  /** The last write, which the next one waits for, so lines keep their order. */
  #last: Promise<LedgerWrite> = Promise.resolve({ kind: "written" });

  constructor({ file }: { readonly file: string }) {
    this.#file = file;
  }

  readonly record = (line: LedgerLine): Promise<LedgerWrite> => {
    this.#last = this.#last.then(() => this.#append(line));
    return this.#last;
  };

  /** Appends a line, making the drain's folder if it's missing. It never throws. */
  async #append(line: LedgerLine): Promise<LedgerWrite> {
    try {
      await mkdir(path.dirname(this.#file), { recursive: true });
      await appendFile(this.#file, `${JSON.stringify(inOrder(line))}\n`);
      return { kind: "written" };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        kind: "unwritable",
        reason: message.replaceAll(/\s*\n\s*/g, " "),
      };
    }
  }
}

/**
 * A line with its keys in the ledger's fixed order for its kind (ADR 0008),
 * whatever order they were given in, so the file reads the same from drain
 * to drain.
 */
function inOrder(line: LedgerLine): LedgerLine {
  switch (line.kind) {
    case "agent-call":
      return agentCallInOrder(line);
    case "check-run":
      return {
        kind: line.kind,
        drain: line.drain,
        feature: line.feature,
        story: line.story,
        check: line.check,
        tier: line.tier,
        label: line.label,
        startedAt: line.startedAt,
        durationMs: line.durationMs,
        outcome: line.outcome,
        exitCode: line.exitCode,
        fingerprint: line.fingerprint === null ? null : [...line.fingerprint],
        output: line.output,
      };
    default:
      throw new Error(
        `A ledger line of an unknown kind: ${JSON.stringify(line satisfies never)}`,
      );
  }
}

/** An agent call's line, with its keys in the ledger's fixed order. */
function agentCallInOrder(
  line: Extract<LedgerLine, { readonly kind: "agent-call" }>,
): LedgerLine {
  const { tokens } = line;
  return {
    kind: line.kind,
    drain: line.drain,
    feature: line.feature,
    story: line.story,
    step: line.step,
    model: line.model,
    effort: line.effort,
    label: line.label,
    startedAt: line.startedAt,
    durationMs: line.durationMs,
    tokens:
      tokens === null
        ? null
        : {
            input: tokens.input,
            output: tokens.output,
            cacheRead: tokens.cacheRead,
            cacheWrite: tokens.cacheWrite,
          },
    costUsd: line.costUsd,
    costBasis: line.costBasis,
    turns: line.turns,
    compactions: line.compactions,
    outcome: line.outcome,
    terminalReason: line.terminalReason,
    transcript: line.transcript,
    leftovers: line.leftovers,
  };
}
