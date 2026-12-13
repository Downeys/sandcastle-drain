// The Tracker port's contract (.claude/rules/testing.md): every tracker reads
// the same feature the same way.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { stringify } from "yaml";
import { FakeTracker } from "../../src/application/ports/fakes/fake-tracker.ts";
import type { Tracker } from "../../src/application/ports/tracker.ts";
import type { StoryStatus } from "../../src/domain/story.ts";
import { LocalTracker } from "../../src/infrastructure/local-tracker/local-tracker.ts";
import { tempFolder } from "../support/temp-folder.ts";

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
      return new LocalTracker({ root });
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
});

/** A story's text: its intro, then its acceptance criteria as a list. */
function storyText(story: ArrangedStory): string {
  const criteria = story.acceptanceCriteria.map((c) => `- ${c}`).join("\n");
  return `${story.intro}\n\n## Acceptance criteria\n\n${criteria}`;
}

/** A Markdown file's frontmatter, as YAML between `---` lines. */
function frontmatter(fields: Record<string, unknown>): string {
  return `---\n${stringify(fields)}---\n`;
}
