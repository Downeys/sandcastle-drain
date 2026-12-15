import type { StoryRun } from "../../../../domain/story-run/story-run.ts";
import type { StoryRunRepository } from "../story-run-repository.ts";
import type { StoryRunRead } from "../types/story-run-read.ts";

/** A story run repository that keeps its story runs in memory. */
export class FakeStoryRunRepository implements StoryRunRepository {
  /** Each story's story runs, as last saved, by number. */
  readonly #runs = new Map<string, Map<number, StoryRun>>();

  readonly start = async (run: {
    readonly feature: string;
    readonly story: string;
    readonly storyBranch: string;
  }): Promise<StoryRun> => {
    const runs = this.#runs.get(keyOf(run.feature, run.story));
    const storyRun: StoryRun = {
      feature: run.feature,
      story: run.story,
      number: Math.max(0, ...(runs?.keys() ?? [])) + 1,
      storyBranch: run.storyBranch,
      steps: [],
    };
    await this.save(storyRun);
    return storyRun;
  };

  readonly save = async (storyRun: StoryRun): Promise<void> => {
    const key = keyOf(storyRun.feature, storyRun.story);
    const runs = this.#runs.get(key) ?? new Map<number, StoryRun>();
    runs.set(storyRun.number, structuredClone(storyRun));
    this.#runs.set(key, runs);
  };

  readonly latest = async (
    feature: string,
    story: string,
  ): Promise<StoryRunRead> => {
    const runs = this.#runs.get(keyOf(feature, story));
    const storyRun = runs?.get(Math.max(0, ...runs.keys()));
    if (storyRun === undefined) return { kind: "none" };
    return { kind: "found", storyRun: structuredClone(storyRun) };
  };
}

/** A story's key, among every feature's. */
function keyOf(feature: string, story: string): string {
  return JSON.stringify([feature, story]);
}
