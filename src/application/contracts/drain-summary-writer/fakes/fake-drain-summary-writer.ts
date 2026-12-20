import type { DrainSummary } from "../../../../domain/accounting/drain-summary/drain-summary.ts";
import type { DrainSummaryWriter } from "../drain-summary-writer.ts";

/**
 * A drain summary writer that keeps each summary in memory, or whose every
 * write throws the error it's given, as a full disk's would. It gives back
 * the path the real writer uses, `summary.md` in the drain's folder.
 */
export class FakeDrainSummaryWriter implements DrainSummaryWriter {
  readonly #rejects: Error | undefined;
  readonly #written: DrainSummary[] = [];

  constructor({ rejects }: { readonly rejects?: Error } = {}) {
    this.#rejects = rejects;
  }

  /** Every summary it was given, in order. */
  get written(): readonly DrainSummary[] {
    return this.#written;
  }

  readonly write = async (
    summary: DrainSummary,
  ): Promise<{ readonly path: string }> => {
    if (this.#rejects !== undefined) throw this.#rejects;
    this.#written.push(structuredClone(summary));
    return { path: `.sandcastle-drain/runs/${summary.drain}/summary.md` };
  };
}
