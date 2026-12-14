import type { Feature } from "../../../domain/feature/feature.ts";
import type { Problem } from "../../problem.ts";
import type { FeatureRead, Tracker } from "../tracker.ts";

/** A tracker that holds its features in memory. */
export class FakeTracker implements Tracker {
  readonly #features: ReadonlyMap<string, Feature>;
  readonly #problems: Readonly<Record<string, readonly Problem[]>>;

  /** `problems` are what stop it reading a feature, by the feature's slug. */
  constructor(
    features: readonly Feature[],
    problems: Readonly<Record<string, readonly Problem[]>> = {},
  ) {
    this.#features = new Map(
      features.map((feature) => [feature.slug, feature]),
    );
    this.#problems = problems;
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
        stories: feature.stories.toSorted((a, b) => a.number - b.number),
      },
    };
  }
}
