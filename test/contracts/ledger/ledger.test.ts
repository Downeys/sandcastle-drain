// The Ledger contract's suite (.claude/rules/testing.md): every ledger keeps
// the lines it's given, in order.
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { FakeLedger } from "../../../src/application/contracts/ledger/fakes/fake-ledger.ts";
import type { Ledger } from "../../../src/application/contracts/ledger/ledger.ts";
import type { LedgerLine } from "../../../src/domain/accounting/ledger-line/ledger-line.ts";
import { JsonLinesLedger } from "../../../src/infrastructure/json-lines-ledger/json-lines-ledger.ts";
import { tempFolder } from "../../utils/temp-folder.ts";

type CheckRunLine = Extract<LedgerLine, { readonly kind: "check-run" }>;

type Implementation = {
  readonly name: string;
  /** A new, empty ledger, and a way to read back the lines it holds. */
  readonly arrange: () => Promise<{
    readonly ledger: Ledger;
    readonly lines: () => Promise<readonly unknown[]>;
  }>;
  /** A ledger that can't be written. */
  readonly arrangeUnwritable: () => Promise<Ledger>;
};

const implementations: readonly Implementation[] = [
  {
    name: "FakeLedger",
    arrange: async () => {
      const ledger = new FakeLedger();
      return { ledger, lines: async () => ledger.lines };
    },
    arrangeUnwritable: async () =>
      new FakeLedger({ unwritable: "the disk is full" }),
  },
  {
    name: "JsonLinesLedger",
    arrange: async () => {
      const file = path.join(
        await tempFolder("drain-ledger-"),
        "2026-12-14T103205Z",
        "ledger.jsonl",
      );
      return {
        ledger: new JsonLinesLedger({ file }),
        lines: async () =>
          (await readFile(file, "utf8"))
            .split("\n")
            .filter((line) => line !== "")
            .map((line): unknown => JSON.parse(line)),
      };
    },
    arrangeUnwritable: async () => {
      // The drain's folder can't be made where a file is.
      const runs = path.join(await tempFolder("drain-ledger-"), "runs");
      await writeFile(runs, "");
      return new JsonLinesLedger({
        file: path.join(runs, "2026-12-14T103205Z", "ledger.jsonl"),
      });
    },
  },
];

/**
 * The implementer's agent call, which returned no valid result and left a
 * file uncommitted.
 */
const implemented: LedgerLine = {
  kind: "agent-call",
  drain: "2026-12-14T103205Z",
  feature: "accounting",
  story: "ledger",
  step: "implementer",
  model: "claude-opus-5-5",
  effort: "xhigh",
  label: "",
  startedAt: "2026-12-14T10:32:07.250Z",
  durationMs: 251_400,
  tokens: {
    input: 1_204,
    output: 18_311,
    cacheRead: 402_118,
    cacheWrite: 61_870,
  },
  costUsd: 2.4637,
  costBasis: "list",
  turns: 41,
  compactions: 1,
  outcome: "no-result",
  terminalReason: "completed",
  transcript: "ledger/1-implementer.transcript.jsonl",
  leftovers: "ledger/1-implementer.uncommitted.patch",
};

/** Its result retry, cut off before its `result` event. */
const retried: LedgerLine = {
  ...implemented,
  startedAt: "2026-12-14T10:36:19.000Z",
  durationMs: 3_750,
  tokens: null,
  costUsd: null,
  turns: null,
  compactions: 0,
  outcome: "failed",
  terminalReason: null,
  transcript: "ledger/2-implementer.transcript.jsonl",
  leftovers: null,
};

/** The next story's implementer, which ended early. */
const nextStory: LedgerLine = {
  ...implemented,
  story: "report",
  effort: "high",
  startedAt: "2026-12-14T10:36:30.500Z",
  durationMs: 900_000,
  turns: 80,
  outcome: "ended-early",
  terminalReason: "max_turns",
  transcript: "report/1-implementer.transcript.jsonl",
};

/** The ledger story's full check `tests`, failing after its implementer. */
const checkFailed: CheckRunLine = {
  kind: "check-run",
  drain: "2026-12-14T103205Z",
  feature: "accounting",
  story: "ledger",
  check: "tests",
  tier: "full",
  label: "",
  startedAt: "2026-12-14T10:36:23.000Z",
  durationMs: 12_400,
  outcome: "failed",
  exitCode: 1,
  fingerprint: [
    "AssertionError: expected '' to be 'one line'",
    "FAIL src/ledger.test.ts > appends a line",
  ],
  output: "ledger/3-full-tests.log",
};

/** The same check, passing after the fixer's call. */
const checkPassed: CheckRunLine = {
  ...checkFailed,
  startedAt: "2026-12-14T10:41:02.500Z",
  durationMs: 11_900,
  outcome: "passed",
  exitCode: 0,
  fingerprint: null,
  output: "ledger/5-full-tests.log",
};

/** The feature review's polisher, which names no story. */
const featureReviewPolished: LedgerLine = {
  ...implemented,
  story: null,
  step: "polisher",
  startedAt: "2026-12-14T10:50:00.000Z",
  outcome: "returned",
  transcript: "_feature-review/4-polisher.transcript.jsonl",
  leftovers: null,
};

/** The feature review's full check `tests`, passing after its polisher. */
const featureReviewChecked: CheckRunLine = {
  ...checkPassed,
  story: null,
  startedAt: "2026-12-14T10:52:00.000Z",
  output: "_feature-review/5-full-tests.log",
};

describe.each(implementations)("$name", ({ arrange, arrangeUnwritable }) => {
  test("reads back lines recorded at once, in the order they were given, each written", async () => {
    const { ledger, lines } = await arrange();

    const writes = [implemented, retried, nextStory].map((line) =>
      ledger.record(line),
    );

    expect(await Promise.all(writes)).toEqual([
      { kind: "written" },
      { kind: "written" },
      { kind: "written" },
    ]);
    expect(await lines()).toEqual([implemented, retried, nextStory]);
  });

  test("keeps agent-call and check-run lines in one order, each as it was given", async () => {
    const { ledger, lines } = await arrange();

    const writes = [implemented, checkFailed, checkPassed, nextStory].map(
      (line) => ledger.record(line),
    );

    expect((await Promise.all(writes)).map(({ kind }) => kind)).toEqual([
      "written",
      "written",
      "written",
      "written",
    ]);
    expect(await lines()).toEqual([
      implemented,
      checkFailed,
      checkPassed,
      nextStory,
    ]);
  });

  test("keeps the feature review's lines, which name no story", async () => {
    const { ledger, lines } = await arrange();

    await ledger.record(featureReviewPolished);
    await ledger.record(featureReviewChecked);

    expect(await lines()).toEqual([
      featureReviewPolished,
      featureReviewChecked,
    ]);
  });

  test("can't write any line to a ledger it can't write, and says why each time", async () => {
    const ledger = await arrangeUnwritable();

    const writes = await Promise.all(
      [implemented, retried].map((line) => ledger.record(line)),
    );

    // A reason on one line, which the progress display can print.
    const reason: unknown = expect.stringMatching(/^[^\n]*\S[^\n]*$/u);
    expect(writes).toEqual([
      { kind: "unwritable", reason },
      { kind: "unwritable", reason },
    ]);
  });
});

describe("JsonLinesLedger, at the edge", () => {
  test("writes each line as one JSON object ending in LF, with every key in a fixed order, nulls included", async () => {
    const { ledger, text } = await jsonLinesLedger();
    // The same line, its keys and its tokens' keys given in another order.
    const { leftovers, transcript, kind, tokens, ...rest } = implemented;
    const shuffled: LedgerLine = {
      leftovers,
      transcript,
      ...rest,
      tokens:
        tokens === null
          ? null
          : {
              cacheWrite: tokens.cacheWrite,
              cacheRead: tokens.cacheRead,
              output: tokens.output,
              input: tokens.input,
            },
      kind,
    };

    await ledger.record(shuffled);
    await ledger.record(retried);

    expect(await text()).toBe(
      [
        '{"kind":"agent-call","drain":"2026-12-14T103205Z","feature":"accounting","story":"ledger","step":"implementer","model":"claude-opus-5-5","effort":"xhigh","label":"","startedAt":"2026-12-14T10:32:07.250Z","durationMs":251400,"tokens":{"input":1204,"output":18311,"cacheRead":402118,"cacheWrite":61870},"costUsd":2.4637,"costBasis":"list","turns":41,"compactions":1,"outcome":"no-result","terminalReason":"completed","transcript":"ledger/1-implementer.transcript.jsonl","leftovers":"ledger/1-implementer.uncommitted.patch"}\n',
        '{"kind":"agent-call","drain":"2026-12-14T103205Z","feature":"accounting","story":"ledger","step":"implementer","model":"claude-opus-5-5","effort":"xhigh","label":"","startedAt":"2026-12-14T10:36:19.000Z","durationMs":3750,"tokens":null,"costUsd":null,"costBasis":"list","turns":null,"compactions":0,"outcome":"failed","terminalReason":null,"transcript":"ledger/2-implementer.transcript.jsonl","leftovers":null}\n',
      ].join(""),
    );
  });

  test("writes a check run's line with every key in a fixed order, and a null fingerprint once the check passes", async () => {
    const { ledger, text } = await jsonLinesLedger();
    // The same line, its keys given in another order.
    const { output, kind, fingerprint, check, ...rest } = checkFailed;
    const shuffled: LedgerLine = { output, fingerprint, ...rest, check, kind };

    await ledger.record(shuffled);
    await ledger.record(checkPassed);

    expect(await text()).toBe(
      [
        `{"kind":"check-run","drain":"2026-12-14T103205Z","feature":"accounting","story":"ledger","check":"tests","tier":"full","label":"","startedAt":"2026-12-14T10:36:23.000Z","durationMs":12400,"outcome":"failed","exitCode":1,"fingerprint":["AssertionError: expected '' to be 'one line'","FAIL src/ledger.test.ts > appends a line"],"output":"ledger/3-full-tests.log"}\n`,
        '{"kind":"check-run","drain":"2026-12-14T103205Z","feature":"accounting","story":"ledger","check":"tests","tier":"full","label":"","startedAt":"2026-12-14T10:41:02.500Z","durationMs":11900,"outcome":"passed","exitCode":0,"fingerprint":null,"output":"ledger/5-full-tests.log"}\n',
      ].join(""),
    );
  });

  test("writes a null story in its place for the feature review's lines", async () => {
    const { ledger, text } = await jsonLinesLedger();

    await ledger.record(featureReviewPolished);
    await ledger.record(featureReviewChecked);

    expect(await text()).toBe(
      [
        '{"kind":"agent-call","drain":"2026-12-14T103205Z","feature":"accounting","story":null,"step":"polisher","model":"claude-opus-5-5","effort":"xhigh","label":"","startedAt":"2026-12-14T10:50:00.000Z","durationMs":251400,"tokens":{"input":1204,"output":18311,"cacheRead":402118,"cacheWrite":61870},"costUsd":2.4637,"costBasis":"list","turns":41,"compactions":1,"outcome":"returned","terminalReason":"completed","transcript":"_feature-review/4-polisher.transcript.jsonl","leftovers":null}\n',
        '{"kind":"check-run","drain":"2026-12-14T103205Z","feature":"accounting","story":null,"check":"tests","tier":"full","label":"","startedAt":"2026-12-14T10:52:00.000Z","durationMs":11900,"outcome":"passed","exitCode":0,"fingerprint":null,"output":"_feature-review/5-full-tests.log"}\n',
      ].join(""),
    );
  });

  test("makes the drain's folder for its first line", async () => {
    const { ledger, folder } = await jsonLinesLedger();

    expect(await ledger.record(implemented)).toEqual({ kind: "written" });

    expect(await readdir(folder)).toEqual(["ledger.jsonl"]);
  });

  test("adds to a ledger that already has lines, and never truncates it", async () => {
    // Two drains started in the same second share a folder.
    const { ledger, folder, file, text } = await jsonLinesLedger();
    await mkdir(folder, { recursive: true });
    await writeFile(file, '{"kind":"agent-call","story":"earlier"}\n');

    await ledger.record(retried);

    expect((await text()).split("\n")).toEqual([
      '{"kind":"agent-call","story":"earlier"}',
      expect.stringContaining(
        '"transcript":"ledger/2-implementer.transcript.jsonl"',
      ),
      "",
    ]);
  });

  test("writes the next line once the drain's folder can be made, after a write that failed", async () => {
    const { ledger, folder, text } = await jsonLinesLedger();
    // A file where the drain's folder goes.
    await mkdir(path.dirname(folder), { recursive: true });
    await writeFile(folder, "");
    expect((await ledger.record(implemented)).kind).toBe("unwritable");
    await rm(folder);

    expect(await ledger.record(retried)).toEqual({ kind: "written" });
    expect((await text()).split("\n")).toEqual([
      expect.stringContaining(
        '"transcript":"ledger/2-implementer.transcript.jsonl"',
      ),
      "",
    ]);
  });
});

/**
 * A JsonLinesLedger whose file is `ledger.jsonl` in a drain's folder that
 * doesn't exist yet: `text` reads the file.
 */
async function jsonLinesLedger() {
  const folder = path.join(
    await tempFolder("drain-ledger-"),
    ".sandcastle-drain",
    "runs",
    "2026-12-14T103205Z",
  );
  const file = path.join(folder, "ledger.jsonl");
  return {
    ledger: new JsonLinesLedger({ file }),
    folder,
    file,
    text: () => readFile(file, "utf8"),
  };
}
