import type { Story } from "./story.ts";

export type DrainOrder =
  | { readonly kind: "ordered"; readonly stories: readonly Story[] }
  | {
      readonly kind: "unorderable";
      readonly problems: readonly OrderProblem[];
    };

/** Why a feature's stories can't be put in a drain order. */
export type OrderProblem =
  | {
      readonly kind: "duplicate-id" | "duplicate-number";
      readonly stories: readonly Story[];
    }
  | {
      readonly kind: "unknown-dependency";
      readonly story: Story;
      readonly dependency: string;
    };

/**
 * The order a drain takes a feature's stories in (GLOSSARY.md): each story
 * after its dependencies, ties broken by the story's number.
 */
export function drainOrder(stories: readonly Story[]): DrainOrder {
  const byNumber = stories.toSorted((a, b) => a.number - b.number);

  const problems: OrderProblem[] = [
    ...sharing(byNumber, (story) => story.id).map((group) => ({
      kind: "duplicate-id" as const,
      stories: group,
    })),
    ...sharing(byNumber, (story) => story.number).map((group) => ({
      kind: "duplicate-number" as const,
      stories: group,
    })),
    ...unknownDependencies(byNumber),
  ];
  if (problems.length > 0) {
    return {
      kind: "unorderable",
      problems: problems.toSorted((a, b) => firstNumber(a) - firstNumber(b)),
    };
  }

  const waiting = [...byNumber];
  const placed = new Set<string>();
  const order: Story[] = [];
  while (waiting.length > 0) {
    const next = waiting.findIndex((story) =>
      story.dependencies.every((dependency) => placed.has(dependency)),
    );
    if (next === -1) break;
    const [story] = waiting.splice(next, 1);
    if (story === undefined) break;
    placed.add(story.id);
    order.push(story);
  }

  return { kind: "ordered", stories: order };
}

function unknownDependencies(stories: readonly Story[]): OrderProblem[] {
  const ids = new Set(stories.map((story) => story.id));
  return stories.flatMap((story) =>
    [...new Set(story.dependencies)]
      .filter((dependency) => !ids.has(dependency))
      .map((dependency) => ({
        kind: "unknown-dependency" as const,
        story,
        dependency,
      })),
  );
}

/** The number of the first story a problem names. */
function firstNumber(problem: OrderProblem): number {
  const named =
    problem.kind === "unknown-dependency" ? [problem.story] : problem.stories;
  return Math.min(...named.map((story) => story.number));
}

/** The groups of stories that share a key, each in the order given. */
function sharing(
  stories: readonly Story[],
  key: (story: Story) => unknown,
): Story[][] {
  const groups = Map.groupBy(stories, key);
  return [...groups.values()].filter((group) => group.length > 1);
}
