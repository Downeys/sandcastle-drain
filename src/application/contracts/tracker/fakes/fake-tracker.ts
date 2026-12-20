import type { Feature } from "../../../../domain/work/feature/feature.ts";
import type { Story } from "../../../../domain/work/story/story.ts";
import type { StoryStatus } from "../../../../domain/work/story/types/story-status.ts";
import type { Problem } from "../../../types/problem.ts";
import type { Tracker } from "../tracker.ts";
import type { FeatureRead } from "../types/feature-read.ts";
import type { StatusUpdate } from "../types/status-update.ts";
import type { StatusWrite } from "../types/status-write.ts";

/**
 * A tracker that holds its features in memory. It keeps each story's status
 * and drain notes by the story's source, so a later read shows what was
 * written. A test plays a person with `setStatus` and `remove`, and looks
 * with `statusOf` and `notesOf`.
 */
export class FakeTracker implements Tracker {
  readonly #features: ReadonlyMap<string, Feature>;
  readonly #problems: Readonly<Record<string, readonly Problem[]>>;
  readonly #statuses = new Map<string, StoryStatus>();
  readonly #notes = new Map<string, readonly string[]>();

  /** `problems` are what stop it reading a feature, by the feature's slug. */
  constructor(
    features: readonly Feature[],
    problems: Readonly<Record<string, readonly Problem[]>> = {},
  ) {
    this.#features = new Map(
      features.map((feature) => [feature.slug, feature]),
    );
    this.#problems = problems;
    for (const { source, status } of features.flatMap((f) => f.stories)) {
      this.#statuses.set(source, status);
    }
  }

  async readFeature(slug: string): Promise<FeatureRead> {
    const problems = this.#problems[slug];
    if (problems !== undefined) return { kind: "unreadable", problems };
    const feature = this.#features.get(slug);
    if (feature === undefined) {
      return {
        kind: "unreadable",
        problems: [{ source: slug, reason: "there's no such feature" }],
      };
    }
    return {
      kind: "read",
      feature: {
        ...feature,
        stories: feature.stories
          .flatMap((story) => {
            const status = this.#statuses.get(story.source);
            return status === undefined ? [] : [{ ...story, status }];
          })
          .toSorted((a, b) => a.number - b.number),
      },
    };
  }

  async updateStatus(
    { source }: Story,
    update: StatusUpdate,
  ): Promise<StatusWrite> {
    const status = this.#statuses.get(source);
    if (status === undefined) {
      return { kind: "unwritable", reason: `${source}: there's no such story` };
    }
    if (status !== update.from) return { kind: "changed", status };
    this.#statuses.set(source, update.to);
    if ("note" in update) {
      this.#notes.set(source, [...this.notesOf(source), update.note]);
    }
    return { kind: "written" };
  }

  /** Sets a story's status, as a person might while a drain runs. */
  readonly setStatus = (source: string, status: StoryStatus): void => {
    this.#statuses.set(source, status);
  };

  /** Takes a story away, as a person might delete its file. */
  readonly remove = (source: string): void => {
    this.#statuses.delete(source);
  };

  /** A story's status now, or undefined if there's no such story. */
  readonly statusOf = (source: string): StoryStatus | undefined =>
    this.#statuses.get(source);

  /** The drain notes written to a story, oldest first. */
  readonly notesOf = (source: string): readonly string[] =>
    this.#notes.get(source) ?? [];
}
