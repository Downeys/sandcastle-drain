import type { Feature } from "../../../domain/feature.ts";
import type { FeatureRead, Tracker } from "../tracker.ts";

/** A tracker that holds its features in memory. */
export class FakeTracker implements Tracker {
  readonly #features: ReadonlyMap<string, Feature>;

  constructor(features: readonly Feature[]) {
    this.#features = new Map(
      features.map((feature) => [feature.slug, feature]),
    );
  }

  async readFeature(slug: string): Promise<FeatureRead> {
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
