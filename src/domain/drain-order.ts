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
      readonly kind: "duplicate-id" | "duplicate-number" | "cycle";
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

  if (waiting.length > 0) {
    return { kind: "unorderable", problems: cycles(waiting) };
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

/**
 * The cycles among the stories that couldn't be ordered, which also hold the
 * stories that only depend on a cycle. Every story in a cycle is named in one,
 * and each cycle runs from its lowest number along the dependencies.
 */
function cycles(waiting: readonly Story[]): OrderProblem[] {
  const byId = new Map(waiting.map((story) => [story.id, story]));
  const named = new Set<Story>();
  const problems: OrderProblem[] = [];
  for (const story of waiting) {
    if (named.has(story)) continue;
    const cycle = shortestCycle(story, byId);
    if (cycle === undefined) continue;
    for (const member of cycle) named.add(member);
    problems.push({ kind: "cycle", stories: cycle });
  }
  return problems;
}

/** The shortest path from a story along its dependencies back to itself. */
function shortestCycle(
  start: Story,
  byId: ReadonlyMap<string, Story>,
): Story[] | undefined {
  const cameFrom = new Map<Story, Story>();
  const queue = [start];
  // An array's iterator also visits what's pushed while it runs.
  for (const current of queue) {
    const dependencies = current.dependencies
      .map((id) => byId.get(id))
      .filter((story) => story !== undefined)
      .toSorted((a, b) => a.number - b.number);
    for (const dependency of dependencies) {
      if (dependency === start) return pathTo(current, cameFrom);
      if (!cameFrom.has(dependency)) {
        cameFrom.set(dependency, current);
        queue.push(dependency);
      }
    }
  }
  return undefined;
}

function pathTo(end: Story, cameFrom: ReadonlyMap<Story, Story>): Story[] {
  const path = [end];
  for (let step = cameFrom.get(end); step; step = cameFrom.get(step)) {
    path.unshift(step);
  }
  return path;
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
