// The Tracker contract's suite (.claude/rules/testing.md): every tracker reads
// the same feature the same way.
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { stringify } from "yaml";
import { FakeTracker } from "../../../src/application/contracts/tracker/fakes/fake-tracker.ts";
import type { Tracker } from "../../../src/application/contracts/tracker/tracker.ts";
import type { StatusUpdate } from "../../../src/application/contracts/tracker/types/status-update.ts";
import type { Problem } from "../../../src/application/types/problem.ts";
import { drainOrder } from "../../../src/domain/drains/drain-order/drain-order.ts";
import type { Story } from "../../../src/domain/work/story/story.ts";
import type { StoryStatus } from "../../../src/domain/work/story/types/story-status.ts";
import { LocalTracker } from "../../../src/infrastructure/local-tracker/local-tracker.ts";
import { tempFolder } from "../../utils/temp-folder.ts";

/** The time on the local tracker's clock, which dates its drain notes. */
const NOW = new Date("2026-12-14T18:22:05.123Z");

/** A feature as a test arranges it, in a form every tracker can hold. */
type ArrangedFeature = {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly stories: readonly ArrangedStory[];
};

type ArrangedStory = {
  readonly number: number;
  readonly id: string;
  readonly title: string;
  readonly status: StoryStatus;
  readonly dependencies: readonly string[];
  readonly intro: string;
  readonly acceptanceCriteria: readonly [string, ...string[]];
};

type Implementation = {
  readonly name: string;
  readonly arrange: (features: readonly ArrangedFeature[]) => Promise<Tracker>;
};

const implementations: readonly Implementation[] = [
  {
    name: "FakeTracker",
    arrange: async (features) =>
      new FakeTracker(
        features.map((feature) => ({
          slug: feature.slug,
          title: feature.title,
          description: feature.description,
          stories: feature.stories.map((story) => ({
            id: story.id,
            number: story.number,
            title: story.title,
            status: story.status,
            dependencies: story.dependencies,
            text: storyText(story),
            acceptanceCriteria: story.acceptanceCriteria,
            source: `${feature.slug}/${story.id}`,
          })),
        })),
      ),
  },
  {
    name: "LocalTracker",
    arrange: async (features) => {
      const root = await tempFolder("drain-tracker-");
      for (const feature of features) {
        const folder = path.join(root, "docs", "features", feature.slug);
        await mkdir(folder, { recursive: true });
        await writeFile(
          path.join(folder, "feature.md"),
          `${frontmatter({ title: feature.title })}\n${feature.description}\n`,
        );
        for (const story of feature.stories) {
          const { number, id, title, status, dependencies } = story;
          await writeFile(
            path.join(folder, `${String(number).padStart(2, "0")}-${id}.md`),
            `${frontmatter({ title, status, dependencies })}\n${storyText(story)}\n`,
          );
        }
      }
      return new LocalTracker({ root, now: () => NOW });
    },
  },
];

const ledger: ArrangedStory = {
  number: 1,
  id: "ledger",
  title: "Record every agent call in the ledger",
  status: "ready",
  dependencies: [],
  intro: "Every agent call's time and tokens go in the ledger.",
  acceptanceCriteria: [
    "Each agent call appends one line to the ledger.",
    "A line holds the call's step, time and tokens.",
  ],
};

const report: ArrangedStory = {
  number: 2,
  id: "report",
  title: "Sum up a drain from its ledger",
  status: "draft",
  dependencies: ["ledger"],
  intro: "The report sums the ledger up per story and step.",
  acceptanceCriteria: ["The report shows the tokens of each step."],
};

const accounting: ArrangedFeature = {
  slug: "accounting",
  title: "Accounting",
  description: "drain keeps count of the time and tokens a drain uses.",
  stories: [report, ledger],
};

describe.each(implementations)("$name", ({ arrange }) => {
  test("reads a feature's slug, title and description", async () => {
    const tracker = await arrange([accounting]);

    const read = await tracker.readFeature("accounting");

    expect(read).toMatchObject({
      kind: "read",
      feature: {
        slug: "accounting",
        title: "Accounting",
        description: "drain keeps count of the time and tokens a drain uses.",
      },
    });
  });

  test("reads each story, in number order", async () => {
    const tracker = await arrange([accounting]);

    const read = await tracker.readFeature("accounting");

    expect(read).toMatchObject({
      kind: "read",
      feature: {
        stories: [
          {
            id: "ledger",
            number: 1,
            title: "Record every agent call in the ledger",
            status: "ready",
            dependencies: [],
            text:
              "Every agent call's time and tokens go in the ledger.\n\n" +
              "## Acceptance criteria\n\n" +
              "- Each agent call appends one line to the ledger.\n" +
              "- A line holds the call's step, time and tokens.",
            acceptanceCriteria: [
              "Each agent call appends one line to the ledger.",
              "A line holds the call's step, time and tokens.",
            ],
          },
          {
            id: "report",
            number: 2,
            title: "Sum up a drain from its ledger",
            status: "draft",
            dependencies: ["ledger"],
            text:
              "The report sums the ledger up per story and step.\n\n" +
              "## Acceptance criteria\n\n" +
              "- The report shows the tokens of each step.",
            acceptanceCriteria: ["The report shows the tokens of each step."],
          },
        ],
      },
    });
  });

  test("reads every status a story can have", async () => {
    const statuses = [
      "draft",
      "ready",
      "in-progress",
      "drained",
      "needs-human",
    ] as const;
    const tracker = await arrange([
      {
        ...accounting,
        stories: statuses.map((status, index) => ({
          ...ledger,
          number: index + 1,
          id: `story-${index + 1}`,
          status,
        })),
      },
    ]);

    const read = await tracker.readFeature("accounting");

    expect(
      read.kind === "read" && read.feature.stories.map((s) => s.status),
    ).toEqual(statuses);
  });

  test("gives each story a source of its own", async () => {
    const tracker = await arrange([accounting]);

    const read = await tracker.readFeature("accounting");

    const sources =
      read.kind === "read" ? read.feature.stories.map((s) => s.source) : [];
    expect(sources).toHaveLength(2);
    expect(new Set(sources).size).toBe(2);
    expect(sources.every((source) => source.length > 0)).toBe(true);
  });

  test("names a feature it doesn't have", async () => {
    const tracker = await arrange([accounting]);

    const read = await tracker.readFeature("billing");

    const problems = read.kind === "unreadable" ? read.problems : [];
    expect(problems).toHaveLength(1);
    expect(problems[0]?.source).toContain("billing");
  });

  test("reads back the status it writes when a story run starts, and when it ends", async () => {
    const tracker = await arrange([accounting]);
    const story = await storyIn(tracker, "ledger");

    const started = await tracker.updateStatus(story, {
      from: "ready",
      to: "in-progress",
    });
    const whileRunning = (await storyIn(tracker, "ledger")).status;
    const ended = await tracker.updateStatus(story, {
      from: "in-progress",
      to: "drained",
      note: "Drained onto feature/accounting.",
    });

    expect([started, whileRunning, ended]).toEqual([
      { kind: "written" },
      "in-progress",
      { kind: "written" },
    ]);
    expect((await storyIn(tracker, "ledger")).status).toBe("drained");
  });

  test("writes nothing, and names the status it found, when a story's status isn't the one to move from", async () => {
    const tracker = await arrange([accounting]);
    const ledgerStory = await storyIn(tracker, "ledger");
    const reportStory = await storyIn(tracker, "report");
    await tracker.updateStatus(ledgerStory, {
      from: "ready",
      to: "in-progress",
    });

    const ledgerAgain = await tracker.updateStatus(ledgerStory, {
      from: "ready",
      to: "in-progress",
    });
    const draft = await tracker.updateStatus(reportStory, {
      from: "in-progress",
      to: "needs-human",
      note: "Needs a human: it's a draft.",
    });

    expect([ledgerAgain, draft]).toEqual([
      { kind: "changed", status: "in-progress" },
      { kind: "changed", status: "draft" },
    ]);
    expect((await storyIn(tracker, "report")).status).toBe("draft");
  });

  test("can't write the status of a story it doesn't have, and says why", async () => {
    const tracker = await arrange([accounting]);
    const story = await storyIn(tracker, "ledger");

    const write = await tracker.updateStatus(
      { ...story, source: story.source.replace("ledger", "budget") },
      { from: "ready", to: "in-progress" },
    );

    expect(write.kind).toBe("unwritable");
    expect(write.kind === "unwritable" && write.reason).toContain("budget");
    expect((await storyIn(tracker, "ledger")).status).toBe("ready");
  });

  test("keeps a story's drain notes out of its text and acceptance criteria", async () => {
    const tracker = await arrange([accounting]);
    const before = await storyIn(tracker, "ledger");
    await tracker.updateStatus(before, { from: "ready", to: "in-progress" });

    await tracker.updateStatus(before, {
      from: "in-progress",
      to: "needs-human",
      note: "Needs a human: the implementer asks: Which currency?\n- Euros?\n- Dollars? (see story/accounting/ledger)",
    });

    const after = await storyIn(tracker, "ledger");
    expect(after.status).toBe("needs-human");
    expect({
      text: after.text,
      acceptanceCriteria: after.acceptanceCriteria,
    }).toEqual({
      text: before.text,
      acceptanceCriteria: before.acceptanceCriteria,
    });
  });
});

/** A story of the accounting feature, as the tracker reads it now. */
async function storyIn(tracker: Tracker, id: string): Promise<Story> {
  const read = await tracker.readFeature("accounting");
  if (read.kind === "unreadable") throw new Error(JSON.stringify(read));
  const found = read.feature.stories.find((story) => story.id === id);
  if (found === undefined) throw new Error(`The feature has no ${id}.`);
  return found;
}

/** A story's text: its intro, then its acceptance criteria as a list. */
function storyText(story: ArrangedStory): string {
  const criteria = story.acceptanceCriteria.map((c) => `- ${c}`).join("\n");
  return `${story.intro}\n\n## Acceptance criteria\n\n${criteria}`;
}

/** A Markdown file's frontmatter, as YAML between `---` lines. */
function frontmatter(fields: Record<string, unknown>): string {
  return `---\n${stringify(fields)}---\n`;
}

// Local stories are files a person writes. These cases only a file can hold.
describe("LocalTracker, at the edge", () => {
  const FEATURE = "---\ntitle: Accounting\n---\n\nKeep count.\n";
  const LEDGER = [
    "---",
    "title: Record every agent call",
    "status: ready",
    "dependencies: []",
    "---",
    "",
    "## Acceptance criteria",
    "",
    "- Each agent call appends a line.",
    "",
  ].join("\n");

  test.each(["../accounting", "Accounting", "accounting/x", ""])(
    "refuses %j as a feature's slug",
    async (slug) => {
      const tracker = await trackerWith({
        "docs/accounting/feature.md": FEATURE,
        "docs/accounting/01-ledger.md": LEDGER,
      });

      expect(await tracker.readFeature(slug)).toEqual({
        kind: "unreadable",
        problems: [
          {
            source: slug,
            reason:
              "isn't a feature's slug, which is lower-case letters, digits and hyphens",
          },
        ],
      });
    },
  );

  test("names the folder of a feature that isn't there", async () => {
    const tracker = await trackerWith({});

    expect(await tracker.readFeature("accounting")).toEqual({
      kind: "unreadable",
      problems: [
        {
          source: "docs/features/accounting/",
          reason: "there's no such feature folder",
        },
      ],
    });
  });

  test("names a missing feature.md", async () => {
    const problems = await problemsIn({
      "docs/features/accounting/01-ledger.md": LEDGER,
    });

    expect(problems).toEqual([
      { source: "docs/features/accounting/feature.md", reason: "is missing" },
    ]);
  });

  test.each([
    ["no title", "---\n---\n", "its frontmatter must hold a title"],
    ["an empty title", "---\ntitle: ''\n---\n", "has an empty title"],
    [
      "an unknown key",
      "---\ntitle: Accounting\nowner: me\n---\n",
      'has an unknown key "owner"',
    ],
  ])("names a feature.md with %s", async (_, featureFile, reason) => {
    const problems = await problemsIn({
      "docs/features/accounting/feature.md": featureFile,
      "docs/features/accounting/01-ledger.md": LEDGER,
    });

    expect(problems).toEqual([
      { source: "docs/features/accounting/feature.md", reason },
    ]);
  });

  test.each([
    "3-ledger.md",
    "03_ledger.md",
    "03-Ledger.md",
    "ledger.md",
    "README.md",
    "03-ledger.MD",
  ])("names %s, which isn't a story's file name", async (name) => {
    const problems = await problemsIn({
      "docs/features/accounting/feature.md": FEATURE,
      "docs/features/accounting/01-ledger.md": LEDGER,
      [`docs/features/accounting/${name}`]: LEDGER,
    });

    expect(problems).toEqual([
      {
        source: `docs/features/accounting/${name}`,
        reason:
          "isn't a story's file name, which is its number and slug, such as 01-ledger.md",
      },
    ]);
  });

  test("passes over files that aren't Markdown, and folders", async () => {
    const tracker = await trackerWith({
      "docs/features/accounting/feature.md": FEATURE,
      "docs/features/accounting/01-ledger.md": LEDGER,
      "docs/features/accounting/notes.txt": "Ask about budgets.\n",
      "docs/features/accounting/drafts/02-report.md": "Not a story yet.\n",
      "docs/features/accounting/03-old.md/01-ledger.md": LEDGER,
    });

    const read = await tracker.readFeature("accounting");

    expect(
      read.kind === "read" && read.feature.stories.map((story) => story.id),
    ).toEqual(["ledger"]);
  });

  test.each([
    [
      "no frontmatter",
      "# Ledger\n\n## Acceptance criteria\n\n- It records.\n",
      "has no frontmatter, which starts with a --- line",
    ],
    [
      "a frontmatter that never ends",
      "---\ntitle: Ledger\nstatus: ready\ndependencies: []\n\n- It records.\n",
      "has no --- line to end its frontmatter",
    ],
    [
      "a key given twice",
      "---\ntitle: Ledger\nstatus: ready\ntitle: Report\ndependencies: []\n---\n",
      "its frontmatter isn't valid YAML at line 4: Map keys must be unique",
    ],
    [
      "a colon in a plain title",
      "---\ntitle: Ledger: every call\nstatus: ready\ndependencies: []\n---\n",
      "its frontmatter isn't valid YAML at line 2: Nested mappings are not allowed in compact mappings",
    ],
    [
      "a frontmatter that's a list",
      "---\n- title\n- status\n---\n",
      "its frontmatter must hold title, status and dependencies",
    ],
    [
      "an empty frontmatter",
      "---\n---\n",
      "its frontmatter must hold title, status and dependencies",
    ],
  ])("names a story with %s", async (_, story, reason) => {
    const problems = await problemsIn({
      "docs/features/accounting/feature.md": FEATURE,
      "docs/features/accounting/01-ledger.md": story,
    });

    expect(problems).toEqual([
      { source: "docs/features/accounting/01-ledger.md", reason },
    ]);
  });

  test.each([
    ["no title", "status: ready\ndependencies: []", ["has no title"]],
    [
      "an empty title",
      "title: '  '\nstatus: ready\ndependencies: []",
      ["has an empty title"],
    ],
    [
      "a title that isn't text",
      "title: 42\nstatus: ready\ndependencies: []",
      ["title must be text"],
    ],
    ["no status", "title: Ledger\ndependencies: []", ["has no status"]],
    [
      "an unknown status",
      "title: Ledger\nstatus: doing\ndependencies: []",
      [
        'status "doing" isn\'t one of draft, ready, in-progress, drained, needs-human',
      ],
    ],
    [
      "no dependencies",
      "title: Ledger\nstatus: ready",
      ["has no dependencies, which are [] when there are none"],
    ],
    [
      "dependencies that aren't a list",
      "title: Ledger\nstatus: ready\ndependencies: report",
      ["dependencies must be a list of story ids"],
    ],
    [
      "a dependency that isn't a story id",
      "title: Ledger\nstatus: ready\ndependencies: [report, Polish, 3]",
      [
        'dependency "Polish" isn\'t a story id',
        "dependency 3 isn't a story id",
      ],
    ],
    [
      "a misspelt key",
      "title: Ledger\nstatus: ready\ndependecies: []",
      [
        "has no dependencies, which are [] when there are none",
        'has an unknown key "dependecies"',
      ],
    ],
  ])("names a story with %s", async (_, fields, reasons) => {
    const problems = await problemsIn({
      "docs/features/accounting/feature.md": FEATURE,
      "docs/features/accounting/01-ledger.md": `---\n${fields}\n---\n\n## Acceptance criteria\n\n- It records.\n`,
    });

    expect(problems).toEqual(
      reasons.map((reason) => ({
        source: "docs/features/accounting/01-ledger.md",
        reason,
      })),
    );
  });

  /** The acceptance criteria the local tracker reads from a story's body. */
  async function criteriaIn(body: string): Promise<readonly string[]> {
    const tracker = await trackerWith({
      "docs/features/accounting/feature.md": FEATURE,
      "docs/features/accounting/01-ledger.md": `---\ntitle: Ledger\nstatus: ready\ndependencies: []\n---\n\n${body}`,
    });
    const read = await tracker.readFeature("accounting");
    if (read.kind === "unreadable") throw new Error(JSON.stringify(read));
    return read.feature.stories[0]?.acceptanceCriteria ?? [];
  }

  test.each([
    [
      "no acceptance criteria heading",
      "The ledger records.\n\n- Each call appends a line.\n",
      "has no ## Acceptance criteria heading",
    ],
    [
      "no list under its heading",
      "## Acceptance criteria\n\nEach call appends a line.\n\n## Notes\n\n- Not a criterion.\n",
      "lists no acceptance criteria under its ## Acceptance criteria heading",
    ],
  ])("names a story with %s", async (_, body, reason) => {
    const problems = await problemsIn({
      "docs/features/accounting/feature.md": FEATURE,
      "docs/features/accounting/01-ledger.md": `---\ntitle: Ledger\nstatus: ready\ndependencies: []\n---\n\n${body}`,
    });

    expect(problems).toEqual([
      { source: "docs/features/accounting/01-ledger.md", reason },
    ]);
  });

  test("reads each top-level item as a criterion, with the lines and items under it", async () => {
    const body = [
      "- Not a criterion, before the heading.",
      "",
      "## Acceptance criteria",
      "",
      "- drain stops when:",
      "  - the folder is missing",
      "  - a status is unknown",
      "- Stories are ordered",
      "  by their dependencies.",
      "- A lazy line",
      "goes on.",
      "",
      "- A criterion after a blank line.",
      "",
      "  Its second paragraph.",
      "",
      "Closing words.",
      "",
      "## Seams under test",
      "",
      "- Not a criterion, after the section.",
    ].join("\n");

    expect(await criteriaIn(body)).toEqual([
      "drain stops when:\n- the folder is missing\n- a status is unknown",
      "Stories are ordered\nby their dependencies.",
      "A lazy line\ngoes on.",
      "A criterion after a blank line.\n\nIts second paragraph.",
    ]);
  });

  test("reads every kind of list item", async () => {
    const body = "## Acceptance criteria\n\n* one\n+ two\n1. three\n2) four\n";

    expect(await criteriaIn(body)).toEqual(["one", "two", "three", "four"]);
  });

  test("reads a heading in any case, past its subheadings, up to the next # or ## heading", async () => {
    const body = [
      "## acceptance Criteria",
      "",
      "### Reading",
      "",
      "- one",
      "",
      "### Writing",
      "",
      "- two",
      "",
      "# Notes",
      "",
      "- Not a criterion.",
    ].join("\n");

    expect(await criteriaIn(body)).toEqual(["one", "two"]);
  });

  test("passes over headings and list items in fenced code", async () => {
    const body = [
      "```md",
      "## Acceptance criteria",
      "",
      "- Not a criterion, in a fence before the heading.",
      "```",
      "",
      "## Acceptance criteria",
      "",
      "- The report looks like this:",
      "",
      "  ~~~md",
      "  ## Not a heading",
      "  - Not a criterion",
      "  ~~~",
      "",
      "```",
      "- Not a criterion, in a fence of its own.",
      "## Not a heading",
      "```",
      "",
      "- The last one.",
    ].join("\n");

    expect(await criteriaIn(body)).toEqual([
      "The report looks like this:\n\n~~~md\n## Not a heading\n- Not a criterion\n~~~",
      "The last one.",
    ]);
  });

  test("reads files with CRLF line endings and a byte order mark as it reads LF ones", async () => {
    const story = `${LEDGER}\nThe ledger:\n\n- records\n`;
    const files = (convert: (text: string) => string) =>
      trackerWith({
        "docs/features/accounting/feature.md": convert(FEATURE),
        "docs/features/accounting/01-ledger.md": convert(story),
      });
    const lf = await (await files((text) => text)).readFeature("accounting");

    const crlf = await (
      await files((text) => `﻿${text.replaceAll("\n", "\r\n")}`)
    ).readFeature("accounting");

    expect(lf.kind).toBe("read");
    expect(crlf).toEqual(lf);
  });

  test("names every broken file at once, in file order", async () => {
    const problems = await problemsIn({
      "docs/features/accounting/feature.md": "---\nowner: me\n---\n",
      "docs/features/accounting/01-ledger.md": LEDGER,
      "docs/features/accounting/02-report.md": LEDGER.replace(
        "status: ready",
        "status: doing",
      ),
      "docs/features/accounting/3-polish.md": LEDGER,
    });

    expect(problems.map(({ source }) => source)).toEqual([
      "docs/features/accounting/feature.md",
      "docs/features/accounting/feature.md",
      "docs/features/accounting/02-report.md",
      "docs/features/accounting/3-polish.md",
    ]);
  });

  test("reads --- lines that end in spaces", async () => {
    const tracker = await trackerWith({
      "docs/features/accounting/feature.md": FEATURE.replaceAll("---", "---  "),
      "docs/features/accounting/01-ledger.md": LEDGER.replaceAll("---", "--- "),
    });

    const read = await tracker.readFeature("accounting");

    expect(read.kind === "read" && read.feature.stories[0]?.title).toBe(
      "Record every agent call",
    );
  });

  // drain notes are dated by the tracker's clock: 2026-12-14 18:22 UTC.
  const START = { from: "ready", to: "in-progress" } as const;
  const DRAINED = {
    from: "in-progress",
    to: "drained",
    note: "Drained onto feature/accounting.",
  } as const;
  const NEEDS_HUMAN = {
    from: "in-progress",
    to: "needs-human",
    note: "Needs a human: the implementer asks: Which currency? (see story/accounting/ledger)",
  } as const;

  test("changes only the status line when a story run starts, and adds a dated drain note when it ends", async () => {
    const storyFile = await ledgerFile(LEDGER);

    await storyFile.update(START);
    const started = await storyFile.text();
    await storyFile.update(DRAINED);

    expect(started).toBe(
      LEDGER.replace("status: ready", "status: in-progress"),
    );
    expect(await storyFile.text()).toBe(
      [
        "---",
        "title: Record every agent call",
        "status: drained",
        "dependencies: []",
        "---",
        "",
        "## Acceptance criteria",
        "",
        "- Each agent call appends a line.",
        "",
        "## Drain notes",
        "",
        "- 2026-12-14 18:22 UTC: Drained onto feature/accounting.",
        "",
      ].join("\n"),
    );
  });

  test("keeps a file's CRLF line endings and byte order mark, and ends its note's lines with CRLF", async () => {
    const storyFile = await ledgerFile(`﻿${withCrlf(LEDGER)}`);

    await storyFile.update(START);
    await storyFile.update(NEEDS_HUMAN);

    expect(await storyFile.text()).toBe(
      `﻿${withCrlf(
        `${LEDGER.replace("status: ready", "status: needs-human")}\n` +
          "## Drain notes\n\n" +
          `- 2026-12-14 18:22 UTC: ${NEEDS_HUMAN.note}\n`,
      )}`,
    );
  });

  test.each([
    ['"ready" # set by hand', '"in-progress" # set by hand'],
    ["'ready'", "'in-progress'"],
  ])("writes status: %s as status: %s", async (before, after) => {
    const storyFile = await ledgerFile(
      LEDGER.replace("status: ready", `status: ${before}`),
    );

    await storyFile.update(START);

    expect(await storyFile.text()).toBe(
      LEDGER.replace("status: ready", `status: ${after}`),
    );
  });

  test("ends a file that has no newline at its end before its drain notes", async () => {
    const storyFile = await ledgerFile(LEDGER.trimEnd());

    await storyFile.update(START);
    await storyFile.update(DRAINED);

    expect(await storyFile.text()).toBe(
      `${LEDGER.replace("status: ready", "status: drained")}\n` +
        "## Drain notes\n\n" +
        "- 2026-12-14 18:22 UTC: Drained onto feature/accounting.\n",
    );
  });

  test.each([
    ["LF", "\n"],
    ["CRLF", "\r\n"],
  ])(
    "adds a note after the last one in a story's drain notes, before the section after them, in a file with %s line endings",
    async (_, eol) => {
      const notes = [
        "## drain Notes",
        "",
        "- 2026-12-13 09:00 UTC: Needs a human: which currency?",
        "  Euros? (see story/accounting/ledger)",
        "",
        "## Notes",
        "",
        "- A person's note.",
        "",
      ];
      const storyFile = await ledgerFile(
        `${LEDGER}\n${notes.join("\n")}`.replaceAll("\n", eol),
      );

      await storyFile.update(START);
      await storyFile.update(DRAINED);

      expect(await storyFile.text()).toBe(
        `${LEDGER.replace("status: ready", "status: drained")}\n${[
          ...notes.slice(0, 4),
          "- 2026-12-14 18:22 UTC: Drained onto feature/accounting.",
          ...notes.slice(4),
        ].join("\n")}`.replaceAll("\n", eol),
      );
    },
  );

  test("puts a blank line between a drain notes heading with nothing under it and the first note", async () => {
    const storyFile = await ledgerFile(`${LEDGER}\n## Drain notes\n`);

    await storyFile.update(START);
    await storyFile.update(DRAINED);

    expect(await storyFile.text()).toBe(
      `${LEDGER.replace("status: ready", "status: drained")}\n` +
        "## Drain notes\n\n" +
        "- 2026-12-14 18:22 UTC: Drained onto feature/accounting.\n",
    );
  });

  test("passes over a drain notes heading in fenced code", async () => {
    const fenced = "```md\n## Drain notes\n\n- Not a note.\n```\n";
    const storyFile = await ledgerFile(`${LEDGER}\n${fenced}`);

    await storyFile.update(START);
    await storyFile.update(DRAINED);

    expect(await storyFile.text()).toBe(
      `${LEDGER.replace("status: ready", "status: drained")}\n${fenced}\n` +
        "## Drain notes\n\n" +
        "- 2026-12-14 18:22 UTC: Drained onto feature/accounting.\n",
    );
  });

  test("indents the other lines of a note under its item", async () => {
    const storyFile = await ledgerFile(LEDGER);
    await storyFile.update(START);

    await storyFile.update({
      ...NEEDS_HUMAN,
      note: "Needs a human: the implementer asks: Which currency?\nEuros or dollars? (see story/accounting/ledger)",
    });

    expect(await storyFile.text()).toContain(
      "\n## Drain notes\n\n" +
        "- 2026-12-14 18:22 UTC: Needs a human: the implementer asks: Which currency?\n" +
        "  Euros or dollars? (see story/accounting/ledger)\n",
    );
  });

  test("leaves a story's drain notes out of its text, up to the next # or ## heading", async () => {
    const tracker = await trackerWith({
      "docs/features/accounting/feature.md": FEATURE,
      "docs/features/accounting/01-ledger.md": [
        LEDGER.replace(
          "## Acceptance criteria",
          "Intro.\n\n## Acceptance criteria",
        ),
        "## Drain notes",
        "",
        "- 2026-12-13 09:00 UTC: Needs a human: which currency?",
        "",
        "### Not a section of its own",
        "",
        "- 2026-12-13 10:00 UTC: Drained onto feature/accounting.",
        "",
        "# Notes",
        "",
        "Kept.",
        "",
      ].join("\n"),
    });

    const read = await tracker.readFeature("accounting");

    expect(read.kind === "read" && read.feature.stories[0]?.text).toBe(
      "Intro.\n\n## Acceptance criteria\n\n- Each agent call appends a line.\n\n# Notes\n\nKept.",
    );
  });

  test("writes nothing, and names the status it found, when a person changed it", async () => {
    const storyFile = await ledgerFile(LEDGER);
    const edited = LEDGER.replace("status: ready", "status: draft");
    await writeFile(storyFile.file, edited);

    const write = await storyFile.update(START);

    expect(write).toEqual({ kind: "changed", status: "draft" });
    expect(await storyFile.text()).toBe(edited);
  });

  test.each([
    [
      "no frontmatter",
      "# Ledger\n",
      "has no frontmatter, which starts with a --- line",
    ],
    ["no status", LEDGER.replace("status: ready\n", ""), "has no status"],
    [
      "an unknown status",
      LEDGER.replace("status: ready", "status: doing"),
      'status "doing" isn\'t one of draft, ready, in-progress, drained, needs-human',
    ],
    [
      "a status that's a list",
      LEDGER.replace("status: ready", "status: [ready]"),
      'status ["ready"] isn\'t one of draft, ready, in-progress, drained, needs-human',
    ],
  ])(
    "can't write the status of a story whose file has %s, says why, and leaves it alone",
    async (_, edited, reason) => {
      const storyFile = await ledgerFile(LEDGER);
      await writeFile(storyFile.file, edited);

      const write = await storyFile.update(START);

      expect(write).toEqual({
        kind: "unwritable",
        reason: `docs/features/accounting/01-ledger.md: ${reason}`,
      });
      expect(await storyFile.text()).toBe(edited);
    },
  );

  test("can't write the status of a story whose file is gone", async () => {
    const storyFile = await ledgerFile(LEDGER);
    await rm(storyFile.file);

    expect(await storyFile.update(START)).toEqual({
      kind: "unwritable",
      reason: "docs/features/accounting/01-ledger.md: is missing",
    });
  });

  /**
   * The ledger story's file, with this text, and a LocalTracker that has
   * read it: `update` moves its status, and `text` reads the file.
   */
  async function ledgerFile(text: string) {
    const root = await tempFolder("drain-tracker-");
    const folder = path.join(root, "docs", "features", "accounting");
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, "feature.md"), FEATURE);
    const file = path.join(folder, "01-ledger.md");
    await writeFile(file, text);
    const tracker = new LocalTracker({ root, now: () => NOW });
    const story = await storyIn(tracker, "ledger");
    return {
      file,
      update: (update: StatusUpdate) => tracker.updateStatus(story, update),
      text: () => readFile(file, "utf8"),
    };
  }
});

/** Text with CRLF line endings in place of LF ones. */
function withCrlf(text: string): string {
  return text.replaceAll("\n", "\r\n");
}

/** A LocalTracker on a temp folder that holds these files and no others. */
async function trackerWith(files: Record<string, string>): Promise<Tracker> {
  const root = await tempFolder("drain-tracker-");
  for (const [file, text] of Object.entries(files)) {
    const target = path.join(root, ...file.split("/"));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, text);
  }
  return new LocalTracker({ root, now: () => NOW });
}

/** What stops the local tracker reading the accounting feature from these files. */
async function problemsIn(
  files: Record<string, string>,
): Promise<readonly Problem[]> {
  const read = await (await trackerWith(files)).readFeature("accounting");
  if (read.kind === "read") throw new Error("The feature was read.");
  return read.problems;
}

test("the local tracker reads this repo's own walking skeleton, which drains in an order", async () => {
  const repo = path.resolve(import.meta.dirname, "..", "..", "..");
  const folder = path.join(repo, "docs", "features", "walking-skeleton");
  const storyFiles = (await readdir(folder))
    .filter((name) => name !== "feature.md")
    .toSorted();

  const read = await new LocalTracker({
    root: repo,
    now: () => NOW,
  }).readFeature("walking-skeleton");

  if (read.kind === "unreadable") throw new Error(JSON.stringify(read));
  expect(
    read.feature.stories.map(
      ({ number, id }) => `${String(number).padStart(2, "0")}-${id}.md`,
    ),
  ).toEqual(storyFiles);
  expect(drainOrder(read.feature.stories).kind).toBe("ordered");
});
