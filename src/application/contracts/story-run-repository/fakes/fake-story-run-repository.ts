import type { StoryRun } from "../../../../domain/drains/story-run/story-run.ts";
import type { StoryRunRepository } from "../story-run-repository.ts";
import type { StoryRunRead } from "../types/story-run-read.ts";

/**
 * A story run repository that keeps its story runs in memory, or whose
 * writes throw the error it's given, from its `from`th write on, starts
 * included, as a full disk's would.
 */
export class FakeStoryRunRepository implements StoryRunRepository {
  /** Each story's story runs, as last saved, by number. */
  readonly #runs = new Map<string, Map<number, StoryRun>>();
  readonly #saves: StoryRun[] = [];
  readonly #rejects: Error | undefined;
  readonly #from: number;
  #writes = 0;

  constructor({
    rejects,
    from = 1,
  }: { readonly rejects?: Error; readonly from?: number } = {}) {
    this.#rejects = rejects;
    this.#from = from;
  }

  /** Every story run it saved, in order, the ones it started included. */
  get saves(): readonly StoryRun[] {
    return this.#saves;
  }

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
    this.#writes += 1;
    if (this.#rejects !== undefined && this.#writes >= this.#from) {
      throw this.#rejects;
    }
    const key = keyOf(storyRun.feature, storyRun.story);
    const runs = this.#runs.get(key) ?? new Map<number, StoryRun>();
    runs.set(storyRun.number, structuredClone(storyRun));
    this.#runs.set(key, runs);
    this.#saves.push(structuredClone(storyRun));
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
