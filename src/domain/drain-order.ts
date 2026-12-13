import type { Story } from "./story.ts";

export type DrainOrder = {
  readonly kind: "ordered";
  readonly stories: readonly Story[];
};

/**
 * The order a drain takes a feature's stories in (GLOSSARY.md): each story
 * after its dependencies, ties broken by the story's number.
 */
export function drainOrder(stories: readonly Story[]): DrainOrder {
  const waiting = stories.toSorted((a, b) => a.number - b.number);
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
