import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import * as z from "zod";
import type { Tracker } from "../../application/contracts/tracker/tracker.ts";
import type { FeatureRead } from "../../application/contracts/tracker/types/feature-read.ts";
import type { StatusUpdate } from "../../application/contracts/tracker/types/status-update.ts";
import type { StatusWrite } from "../../application/contracts/tracker/types/status-write.ts";
import type { Problem } from "../../application/types/problem.ts";
import { STORY_STATUSES } from "../../domain/story/constants/story-statuses.ts";
import type { Story } from "../../domain/story/story.ts";
import { acceptanceCriteria } from "./utils/acceptance-criteria.ts";
import { frontmatter } from "./utils/frontmatter.ts";
import { withDrainNote } from "./utils/with-drain-note.ts";
import { withStatus } from "./utils/with-status.ts";
import { withoutDrainNotes } from "./utils/without-drain-notes.ts";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const STORY_FILE = /^(\d{2,})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;
const MARKDOWN = /\.md$/i;

const title = z
  .string({
    error: (issue) =>
      issue.input === undefined ? "has no title" : "title must be text",
  })
  .trim()
  .min(1, { error: "has an empty title" });

const featureFields = fields("a title", { title });

const status = z.enum(STORY_STATUSES, {
  error: (issue) =>
    issue.input === undefined
      ? "has no status"
      : `status ${JSON.stringify(issue.input)} isn't one of ${STORY_STATUSES.join(", ")}`,
});

const notAStoryId = (issue: { readonly input?: unknown }) =>
  `dependency ${JSON.stringify(issue.input)} isn't a story id`;

const dependencies = z.array(
  z.string({ error: notAStoryId }).regex(SLUG, { error: notAStoryId }),
  {
    error: (issue) =>
      issue.input === undefined
        ? "has no dependencies, which are [] when there are none"
        : "dependencies must be a list of story ids",
  },
);

const storyFields = fields("title, status and dependencies", {
  title,
  status,
  dependencies,
});

/**
 * Local stories (ADR 0001): a feature is a folder, `docs/features/<slug>/`,
 * with a `feature.md`, and each story is a file in it named `NN-<slug>.md`.
 * A story's status and drain notes are written in its file, in the working
 * tree, and its `## Drain notes` section is left out of what's read.
 */
export class LocalTracker implements Tracker {
  readonly #root: string;
  readonly #now: () => Date;

  /** `now` dates the drain notes. */
  constructor({
    root,
    now,
  }: {
    readonly root: string;
    readonly now: () => Date;
  }) {
    this.#root = root;
    this.#now = now;
  }

  async readFeature(slug: string): Promise<FeatureRead> {
    // The slug becomes a path, so it never leads out of docs/features/.
    if (!SLUG.test(slug)) {
      return unreadable(
        slug,
        "isn't a feature's slug, which is lower-case letters, digits and hyphens",
      );
    }
    const folder = `docs/features/${slug}`;
    const entries = await this.#list(folder);
    if (entries === undefined) {
      return unreadable(`${folder}/`, "there's no such feature folder");
    }

    const problems: Problem[] = [];
    const feature = await this.#parse(`${folder}/feature.md`, featureFields);
    if (feature.kind === "problems") problems.push(...feature.problems);

    const stories: Story[] = [];
    for (const name of entries.toSorted()) {
      if (name === "feature.md" || !MARKDOWN.test(name)) continue;
      const source = `${folder}/${name}`;
      const match = STORY_FILE.exec(name);
      if (match === null) {
        problems.push({
          source,
          reason:
            "isn't a story's file name, which is its number and slug, such as 01-ledger.md",
        });
        continue;
      }
      const [, number = "", id = ""] = match;
      const file = await this.#parse(source, storyFields);
      if (file.kind === "problems") {
        problems.push(...file.problems);
        continue;
      }
      const body = withoutDrainNotes(file.body);
      const criteria = acceptanceCriteria(body);
      if (criteria === undefined) {
        problems.push({
          source,
          reason: "has no ## Acceptance criteria heading",
        });
        continue;
      }
      const [first, ...rest] = criteria;
      if (first === undefined) {
        problems.push({
          source,
          reason:
            "lists no acceptance criteria under its ## Acceptance criteria heading",
        });
        continue;
      }
      stories.push({
        id,
        number: Number(number),
        ...file.fields,
        text: body,
        acceptanceCriteria: [first, ...rest],
        source,
      });
    }

    if (feature.kind === "problems" || problems.length > 0) {
      return { kind: "unreadable", problems };
    }
    return {
      kind: "read",
      feature: {
        slug,
        title: feature.fields.title,
        description: feature.body,
        stories: stories.toSorted((a, b) => a.number - b.number),
      },
    };
  }

  async updateStatus(
    { source }: Story,
    update: StatusUpdate,
  ): Promise<StatusWrite> {
    const text = await this.#read(source);
    if (text === undefined) {
      return { kind: "unwritable", reason: `${source}: is missing` };
    }
    const moved = withStatus(text, update.from, update.to);
    switch (moved.kind) {
      case "set":
        break;
      case "changed":
        return moved;
      case "unwritable":
        return { kind: "unwritable", reason: `${source}: ${moved.reason}` };
      default:
        throw new Error(
          `A status move of an unknown kind: ${JSON.stringify(moved satisfies never)}`,
        );
    }
    // In place, not through a renamed temp file: on Windows a rename fails
    // while an indexer or antivirus holds the file.
    await writeFile(
      this.#path(source),
      "note" in update
        ? withDrainNote(moved.text, update.note, this.#now())
        : moved.text,
    );
    return { kind: "written" };
  }

  /** A file's frontmatter, checked against its schema, and its body. */
  async #parse<Fields>(
    source: string,
    schema: z.ZodType<Fields>,
  ): Promise<
    | {
        readonly kind: "parsed";
        readonly fields: Fields;
        readonly body: string;
      }
    | { readonly kind: "problems"; readonly problems: readonly Problem[] }
  > {
    const text = await this.#read(source);
    if (text === undefined) {
      return { kind: "problems", problems: [{ source, reason: "is missing" }] };
    }
    const file = frontmatter(text);
    if (file.kind === "invalid") {
      return { kind: "problems", problems: [{ source, reason: file.reason }] };
    }
    const parsed = schema.safeParse(file.fields);
    if (!parsed.success) {
      return {
        kind: "problems",
        problems: parsed.error.issues.map((issue) => ({
          source,
          reason: issue.message,
        })),
      };
    }
    return { kind: "parsed", fields: parsed.data, body: file.body };
  }

  /** The files in a folder of the target repo, or undefined if it's missing. */
  async #list(folder: string): Promise<string[] | undefined> {
    try {
      const entries = await readdir(this.#path(folder), {
        withFileTypes: true,
      });
      return entries
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name);
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  }

  /** A file of the target repo, or undefined if it's missing. */
  async #read(source: string): Promise<string | undefined> {
    try {
      return await readFile(this.#path(source), "utf8");
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  }

  /** A path in the target repo, given with `/` as messages show it. */
  #path(source: string): string {
    return path.join(this.#root, ...source.split("/"));
  }
}

/**
 * A frontmatter's schema. It refuses keys it doesn't know, which catches
 * typos, and anything but keys, which it names.
 */
function fields<Shape extends z.ZodRawShape>(holds: string, shape: Shape) {
  return z.strictObject(shape, {
    error: (issue) => {
      if (issue.code === "unrecognized_keys") {
        const keys = issue.keys.map((key) => JSON.stringify(key));
        return keys.length === 1
          ? `has an unknown key ${keys.join("")}`
          : `has unknown keys ${keys.join(", ")}`;
      }
      return `its frontmatter must hold ${holds}`;
    },
  });
}

function unreadable(source: string, reason: string): FeatureRead {
  return { kind: "unreadable", problems: [{ source, reason }] };
}

function isMissing(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error.code === "ENOENT" || error.code === "ENOTDIR")
  );
}
