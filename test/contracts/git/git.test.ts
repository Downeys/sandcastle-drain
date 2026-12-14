// The Git contract's suite (.claude/rules/testing.md): every git cuts
// branches the same way.
import { describe, expect, test } from "vitest";
import { FakeGit } from "../../../src/application/contracts/git/fakes/fake-git.ts";
import type { Git } from "../../../src/application/contracts/git/git.ts";

/** A repo as a test arranges it, and a way to see where its branches point. */
type Arranged = {
  readonly git: Git;
  /** The commit a branch points at, or undefined if there's no such branch. */
  readonly tipOf: (branch: string) => Promise<string | undefined>;
};

type Implementation = {
  readonly name: string;
  /**
   * A repo with these branches. Each branch after the first is one commit
   * ahead of the first, so no two branches point at the same commit.
   */
  readonly arrange: (
    branches: readonly [string, ...string[]],
  ) => Promise<Arranged>;
};

const implementations: readonly Implementation[] = [
  {
    name: "FakeGit",
    arrange: async (branches) => {
      const git = new FakeGit(
        Object.fromEntries(
          branches.map((branch, index) => [branch, `c${index}`]),
        ),
      );
      return { git, tipOf: async (branch) => git.tipOf(branch) };
    },
  },
];

describe.each(implementations)("$name", ({ arrange }) => {
  test("cuts a new branch from the tip of another", async () => {
    const { git, tipOf } = await arrange(["main"]);

    const creation = await git.createBranch("feature/accounting", "main");

    expect(creation).toEqual({ kind: "created" });
    expect(await tipOf("feature/accounting")).toBe(await tipOf("main"));
  });

  test("leaves a branch that exists as it is", async () => {
    const { git, tipOf } = await arrange(["main", "feature/accounting"]);
    const before = await tipOf("feature/accounting");

    const creation = await git.createBranch("feature/accounting", "main");

    expect(creation).toEqual({ kind: "exists" });
    expect(await tipOf("feature/accounting")).toBe(before);
  });

  test("cuts nothing from a branch that isn't there", async () => {
    const { git, tipOf } = await arrange(["trunk"]);

    const creation = await git.createBranch("feature/accounting", "main");

    expect(creation).toEqual({ kind: "missing-base" });
    expect(await tipOf("feature/accounting")).toBeUndefined();
  });

  test("cuts a branch whose name has slashes from another such branch", async () => {
    const { git, tipOf } = await arrange(["main", "feature/accounting"]);

    const creation = await git.createBranch(
      "story/accounting/ledger",
      "feature/accounting",
    );

    expect(creation).toEqual({ kind: "created" });
    expect(await tipOf("story/accounting/ledger")).toBe(
      await tipOf("feature/accounting"),
    );
  });
});
