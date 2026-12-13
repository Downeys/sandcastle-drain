import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import * as z from "zod";
import type { Problem } from "../../application/problem.ts";
import type { FeatureRead, Tracker } from "../../application/ports/tracker.ts";
import { STORY_STATUSES, type Story } from "../../domain/story.ts";
import { acceptanceCriteria } from "./acceptance-criteria.ts";
import { frontmatter } from "./frontmatter.ts";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const STORY_FILE = /^(\d{2,})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;

const featureFields = z.strictObject({ title: z.string().trim().min(1) });

const storyFields = z.strictObject({
  title: z.string().trim().min(1),
  status: z.enum(STORY_STATUSES),
  dependencies: z.array(z.string().regex(SLUG)),
});

/**
 * Local stories (ADR 0001): a feature is a folder, `docs/features/<slug>/`,
 * with a `feature.md`, and each story is a file in it named `NN-<slug>.md`.
 */
export class LocalTracker implements Tracker {
  readonly #root: string;

  constructor({ root }: { readonly root: string }) {
    this.#root = root;
  }

  async readFeature(slug: string): Promise<FeatureRead> {
    const folder = `docs/features/${slug}`;
    const entries = await this.#list(folder);
    if (entries === undefined) {
      return unreadable(`${folder}/`, "there's no such feature folder");
    }

    const problems: Problem[] = [];
    const featureSource = `${folder}/feature.md`;
    const feature = frontmatter(await this.#read(featureSource));
    if (feature.kind === "invalid") {
      return unreadable(featureSource, feature.reason);
    }
    const featureParsed = featureFields.safeParse(feature.fields);
    if (!featureParsed.success) {
      return unreadable(featureSource, z.prettifyError(featureParsed.error));
    }

    const stories: Story[] = [];
    for (const name of entries.toSorted()) {
      const match = STORY_FILE.exec(name);
      if (match === null) continue;
      const [, number = "", id = ""] = match;
      const source = `${folder}/${name}`;
      const file = frontmatter(await this.#read(source));
      if (file.kind === "invalid") {
        problems.push({ source, reason: file.reason });
        continue;
      }
      const fields = storyFields.safeParse(file.fields);
      if (!fields.success) {
        problems.push({ source, reason: z.prettifyError(fields.error) });
        continue;
      }
      const [first, ...rest] = acceptanceCriteria(file.body);
      if (first === undefined) {
        problems.push({ source, reason: "has no acceptance criteria" });
        continue;
      }
      stories.push({
        id,
        number: Number(number),
        ...fields.data,
        text: file.body,
        acceptanceCriteria: [first, ...rest],
        source,
      });
    }

    if (problems.length > 0) return { kind: "unreadable", problems };
    return {
      kind: "read",
      feature: {
        slug,
        title: featureParsed.data.title,
        description: feature.body,
        stories: stories.toSorted((a, b) => a.number - b.number),
      },
    };
  }

  /** The names in a folder of the target repo, or undefined if it's missing. */
  async #list(folder: string): Promise<string[] | undefined> {
    try {
      return await readdir(this.#path(folder));
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  }

  #read(source: string): Promise<string> {
    return readFile(this.#path(source), "utf8");
  }

  /** A path in the target repo, given with `/` as messages show it. */
  #path(source: string): string {
    return path.join(this.#root, ...source.split("/"));
  }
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
