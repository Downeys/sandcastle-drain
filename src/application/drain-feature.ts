import { drainOrder } from "../domain/drain-order/drain-order.ts";
import type { OrderProblem } from "../domain/drain-order/types/order-problem.ts";
import type { Story } from "../domain/story/story.ts";
import type { Problem } from "./problem.ts";
import type { Tracker } from "./ports/tracker.ts";

export type DrainFeatureResult =
  | {
      readonly kind: "planned";
      readonly feature: { readonly slug: string; readonly title: string };
      /** The ready stories, in drain order. */
      readonly stories: readonly {
        readonly id: string;
        readonly title: string;
      }[];
    }
  | { readonly kind: "invalid"; readonly problems: readonly Problem[] };

/**
 * Drains a feature (GLOSSARY.md). So far it checks the feature and lists the
 * ready stories it would drain, in drain order.
 */
export async function drainFeature(
  slug: string,
  { tracker }: { readonly tracker: Tracker },
): Promise<DrainFeatureResult> {
  const read = await tracker.readFeature(slug);
  if (read.kind === "unreadable") {
    return { kind: "invalid", problems: read.problems };
  }
  const { feature } = read;

  // Every story counts for the order, since a ready story can depend on one
  // that has drained.
  const order = drainOrder(feature.stories);
  if (order.kind === "unorderable") {
    return { kind: "invalid", problems: order.problems.map(described) };
  }

  return {
    kind: "planned",
    feature: { slug: feature.slug, title: feature.title },
    stories: order.stories
      .filter((story) => story.status === "ready")
      .map(({ id, title }) => ({ id, title })),
  };
}

/** An order problem, as the stories it names and what's wrong with them. */
function described(problem: OrderProblem): Problem {
  switch (problem.kind) {
    case "duplicate-id":
      return {
        source: sources(problem.stories),
        reason: `share the id ${JSON.stringify(problem.stories[0]?.id)}`,
      };
    case "duplicate-number":
      return {
        source: sources(problem.stories),
        reason: `share the number ${String(problem.stories[0]?.number)}`,
      };
    case "unknown-dependency":
      return {
        source: problem.story.source,
        reason: `depends on ${JSON.stringify(problem.dependency)}, which is no story in this feature`,
      };
    case "cycle": {
      const [first, ...rest] = problem.stories;
      if (first === undefined || rest.length === 0) {
        return {
          source: sources(problem.stories),
          reason: "depends on itself",
        };
      }
      const ids = [...problem.stories, first].map((story) => story.id);
      return {
        source: sources(problem.stories),
        reason: `depend on each other in a cycle: ${ids.join(" → ")}`,
      };
    }
    default:
      throw new Error(
        `An order problem of an unknown kind: ${JSON.stringify(problem satisfies never)}`,
      );
  }
}

function sources(stories: readonly Story[]): string {
  return stories.map((story) => story.source).join(", ");
}
