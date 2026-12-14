import type { Git } from "../git.ts";
import type { BranchCreation } from "../types/branch-creation.ts";

/** A git that holds its branches in memory, each as the commit it points at. */
export class FakeGit implements Git {
  readonly #tips: Map<string, string>;

  /** `tips` holds the commit each branch points at, by the branch's name. */
  constructor(tips: Readonly<Record<string, string>>) {
    this.#tips = new Map(Object.entries(tips));
  }

  readonly createBranch = async (
    branch: string,
    from: string,
  ): Promise<BranchCreation> => {
    if (this.#tips.has(branch)) return { kind: "exists" };
    const tip = this.#tips.get(from);
    if (tip === undefined) return { kind: "missing-base" };
    this.#tips.set(branch, tip);
    return { kind: "created" };
  };

  /** The commit a branch points at, or undefined if there's no such branch. */
  readonly tipOf = (branch: string): string | undefined =>
    this.#tips.get(branch);
}
