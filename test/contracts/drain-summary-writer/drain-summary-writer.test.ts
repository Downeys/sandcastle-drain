// The DrainSummaryWriter contract's suite (.claude/rules/testing.md): every
// writer puts a drain's summary where a person finds it, over any earlier
// one, and throws when it can't.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";
import type { DrainSummaryWriter } from "../../../src/application/contracts/drain-summary-writer/drain-summary-writer.ts";
import { FakeDrainSummaryWriter } from "../../../src/application/contracts/drain-summary-writer/fakes/fake-drain-summary-writer.ts";
import type { DrainSummary } from "../../../src/domain/accounting/drain-summary/drain-summary.ts";
import { MarkdownDrainSummaryWriter } from "../../../src/infrastructure/markdown-drain-summary-writer/markdown-drain-summary-writer.ts";
import { drainSummaryMarkdown } from "../../../src/infrastructure/markdown-drain-summary-writer/utils/drain-summary-markdown.ts";
import { createScratchRepo } from "../../utils/scratch-repo.ts";

type Implementation = {
  readonly name: string;
  /**
   * A new writer, and a way to read back what a person finds at the path it
   * gave, as `seen` gives a summary that was written there.
   */
  readonly arrange: () => Promise<{
    readonly writer: DrainSummaryWriter;
    readonly read: (where: string) => Promise<unknown>;
    readonly seen: (summary: DrainSummary) => unknown;
  }>;
  /** A writer that can't write. */
  readonly arrangeUnwritable: () => Promise<DrainSummaryWriter>;
};

const implementations: readonly Implementation[] = [
  {
    name: "FakeDrainSummaryWriter",
    arrange: async () => {
      const writer = new FakeDrainSummaryWriter();
      return {
        writer,
        read: async () => writer.written.at(-1),
        seen: (summary) => summary,
      };
    },
    arrangeUnwritable: async () =>
      new FakeDrainSummaryWriter({ rejects: new Error("the disk is full") }),
  },
  {
    name: "MarkdownDrainSummaryWriter",
    arrange: async () => {
      const { writer, root } = await markdownDrainSummaryWriter();
      return {
        writer,
        read: (where) => readFile(path.join(root, where), "utf8"),
        seen: drainSummaryMarkdown,
      };
    },
    arrangeUnwritable: async () => {
      // The drain's folder can't be made where a file is.
      const { writer, folder } = await markdownDrainSummaryWriter();
      await mkdir(path.dirname(folder), { recursive: true });
      await writeFile(folder, "");
      return writer;
    },
  },
];

/** A drain that drained its one story, whose feature review didn't run. */
const DRAINED: DrainSummary = {
  drain: "2026-12-14T103205Z",
  feature: { slug: "accounting", title: "Accounting" },
  featureBranch: "feature/accounting",
  stories: [
    {
      kind: "ran",
      story: { id: "ledger", title: "Record every agent call" },
      storyBranch: "story/accounting/ledger",
      outcome: { kind: "drained", summary: "Recorded every agent call." },
      left: { deferred: [], declined: [] },
      steps: [],
      total: {
        durationMs: 0,
        agentCalls: 0,
        checkRuns: 0,
        tokens: 0,
        costUsd: 0,
        unknownTokens: 0,
        unknownCost: 0,
      },
    },
  ],
  featureReview: { kind: "not-run", because: "no-lens" },
  total: {
    durationMs: 0,
    agentCalls: 0,
    checkRuns: 0,
    tokens: 0,
    costUsd: 0,
    unknownTokens: 0,
    unknownCost: 0,
  },
};

/** The same drain, its story skipped this time. */
const SKIPPED: DrainSummary = {
  ...DRAINED,
  stories: [
    {
      kind: "skipped",
      story: { id: "ledger", title: "Record every agent call" },
      reason: { kind: "status-changed", status: "draft" },
    },
  ],
  featureReview: { kind: "not-run", because: "nothing-drained" },
};

describe.each(implementations)("$name", ({ arrange, arrangeUnwritable }) => {
  test("writes the summary, and gives back where a person finds it: summary.md", async () => {
    const { writer, read, seen } = await arrange();

    const { path: where } = await writer.write(DRAINED);

    expect(where).toMatch(/summary\.md$/u);
    expect(await read(where)).toEqual(seen(DRAINED));
  });

  test("writes a second summary of the same drain over the first", async () => {
    const { writer, read, seen } = await arrange();

    const first = await writer.write(DRAINED);
    const second = await writer.write(SKIPPED);

    expect(second.path).toBe(first.path);
    expect(await read(second.path)).toEqual(seen(SKIPPED));
  });

  test("throws when it can't write the summary, saying why", async () => {
    const writer = await arrangeUnwritable();

    await expect(writer.write(DRAINED)).rejects.toThrow(/\S/u);
  });
});

describe("MarkdownDrainSummaryWriter, at the edge", () => {
  test("makes the drain's folder, and writes the summary there as Markdown in UTF-8 with no BOM, its lines ending in LF and the file in one", async () => {
    const { writer, folder, file } = await markdownDrainSummaryWriter();

    await writer.write(DRAINED);

    expect(await readdir(folder)).toEqual(["summary.md"]);
    const bytes = await readFile(file);
    const text = bytes.toString("utf8");
    expect(text).toBe(drainSummaryMarkdown(DRAINED));
    expect({
      bom: bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])),
      crs: text.includes("\r"),
      ending: text.endsWith("\n") && !text.endsWith("\n\n"),
    }).toEqual({ bom: false, crs: false, ending: true });
  });

  test("gives back the summary's path from the repo's root, with the host's separators", async () => {
    const { writer } = await markdownDrainSummaryWriter();

    expect(await writer.write(DRAINED)).toEqual({
      path: path.join(".sandcastle-drain", "runs", DRAINED.drain, "summary.md"),
    });
  });

  test("adds .sandcastle-drain/runs/ to the repo's info/exclude, once, so the repo's status stays clean", async () => {
    const { writer, repo } = await markdownDrainSummaryWriter();
    const exclude = path.resolve(
      repo.path,
      await repo.git("rev-parse", "--git-path", "info/exclude"),
    );

    await writer.write(DRAINED);
    await writer.write(SKIPPED);

    expect({
      times: (await readFile(exclude, "utf8"))
        .split("\n")
        .filter((line) => line === ".sandcastle-drain/runs/").length,
      status: await repo.git("status", "--porcelain"),
    }).toEqual({ times: 1, status: "" });
  });

  test("names the file it can't write, and why", async () => {
    const { writer, folder, file } = await markdownDrainSummaryWriter();
    await mkdir(path.dirname(folder), { recursive: true });
    await writeFile(folder, "");

    const written = writer.write(DRAINED);

    await expect(written).rejects.toThrow(
      `can't write the drain summary to ${file}: `,
    );
  });
});

/**
 * A MarkdownDrainSummaryWriter on a scratch repo, whose file is `summary.md`
 * in the drain's folder, which doesn't exist yet.
 */
async function markdownDrainSummaryWriter() {
  const repo = await createScratchRepo();
  const folder = path.join(
    repo.path,
    ".sandcastle-drain",
    "runs",
    DRAINED.drain,
  );
  const file = path.join(folder, "summary.md");
  return {
    writer: new MarkdownDrainSummaryWriter({ root: repo.path, file }),
    repo,
    root: repo.path,
    folder,
    file,
  };
}
