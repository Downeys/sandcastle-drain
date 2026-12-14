import type { Story } from "../story/story.ts";

/**
 * The stories that hold a ready story back, so a drain skips it, in number
 * order. An empty list means the story can start.
 *
 * They're its dependencies, direct or indirect, that aren't drained. A ready
 * one that is itself held back isn't named: what holds it back is.
 */
export function waitingOn(
  story: Story,
  stories: readonly Story[],
): readonly Story[] {
  const byId = new Map(stories.map((s) => [s.id, s]));
  const notDrained = (of: Story) =>
    dependenciesOf(of, byId).filter((s) => s.status !== "drained");
  return notDrained(story)
    .filter((s) => s.status !== "ready" || notDrained(s).length === 0)
    .toSorted((a, b) => a.number - b.number);
}

/** A story's dependencies, direct and indirect, each once. */
function dependenciesOf(
  story: Story,
  byId: ReadonlyMap<string, Story>,
): Story[] {
  const found = new Set<Story>();
  const pending = [story];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    for (const id of next.dependencies) {
      const dependency = byId.get(id);
      if (dependency === undefined || found.has(dependency)) continue;
      found.add(dependency);
      pending.push(dependency);
    }
  }
  return [...found];
}
