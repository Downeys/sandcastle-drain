import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DrainSummaryWriter } from "../../application/contracts/drain-summary-writer/drain-summary-writer.ts";
import type { DrainSummary } from "../../domain/accounting/drain-summary/drain-summary.ts";
import { RUNS_FOLDER } from "../constants/runs-folder.ts";
import { excludeFolders } from "../utils/exclude-folders.ts";
import { drainSummaryMarkdown } from "./utils/drain-summary-markdown.ts";

/**
 * Writes a drain's summary as Markdown in a file of its own, such as the
 * target repo's `.sandcastle-drain/runs/<drain>/summary.md`, beside the
 * drain's ledger, whose transcripts it links from there (ADR 0008).
 */
export class MarkdownDrainSummaryWriter implements DrainSummaryWriter {
  /** The target repo. */
  readonly #root: string;
  readonly #file: string;
  /**
   * The runs folder's line in info/exclude, which the first write adds. A
   * drain that skipped every story opened no sandbox and saved no story
   * run, so nothing else added it.
   */
  #excluded: Promise<void> | undefined;

  constructor({
    root,
    file,
  }: {
    readonly root: string;
    readonly file: string;
  }) {
    this.#root = root;
    this.#file = file;
  }

  /**
   * Writes the whole file at once. Nothing reads it back, so a write cut
   * short needs no temp file.
   */
  readonly write = async (
    summary: DrainSummary,
  ): Promise<{ readonly path: string }> => {
    try {
      this.#excluded ??= excludeFolders(this.#root, [`${RUNS_FOLDER}/`]);
      await this.#excluded;
      await mkdir(path.dirname(this.#file), { recursive: true });
      await writeFile(this.#file, drainSummaryMarkdown(summary), "utf8");
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(
        `can't write the drain summary to ${this.#file}: ${reason}`,
        { cause: error },
      );
    }
    return { path: path.relative(this.#root, this.#file) };
  };
}
