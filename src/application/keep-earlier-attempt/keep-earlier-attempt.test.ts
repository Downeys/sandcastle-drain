import { expect, test } from "vitest";
import { FakeGit } from "../contracts/git/fakes/fake-git.ts";
import { keepEarlierAttempt } from "./keep-earlier-attempt.ts";

test("keeps a branch an earlier drain left as its first attempt", async () => {
  const git = new FakeGit();
  const earlier = git.commit("story/accounting/ledger", {
    "ledger.txt": "1\n",
  });

  const kept = await keepEarlierAttempt("story/accounting/ledger", git);

  expect(kept).toEqual({
    kind: "kept",
    keptAs: "story/accounting/ledger-attempt-1",
  });
  expect(git.tipOf("story/accounting/ledger-attempt-1")).toBe(earlier);
  expect(git.tipOf("story/accounting/ledger")).toBeUndefined();
});

test("keeps it as the first attempt name that earlier drains left free", async () => {
  const git = new FakeGit();
  const first = git.commit("story/accounting/ledger-attempt-1", {
    "ledger.txt": "1\n",
  });
  const second = git.commit("story/accounting/ledger-attempt-2", {
    "ledger.txt": "2\n",
  });
  const earlier = git.commit("story/accounting/ledger", {
    "ledger.txt": "3\n",
  });

  const kept = await keepEarlierAttempt("story/accounting/ledger", git);

  expect(kept).toEqual({
    kind: "kept",
    keptAs: "story/accounting/ledger-attempt-3",
  });
  expect(
    [1, 2, 3].map((n) => git.tipOf(`story/accounting/ledger-attempt-${n}`)),
  ).toEqual([first, second, earlier]);
});

test("keeps nothing while a worktree has the branch checked out, and says where", async () => {
  const git = new FakeGit();
  const earlier = git.commit("story/accounting/ledger", {
    "ledger.txt": "1\n",
  });
  git.checkOut("story/accounting/ledger", "/work/ledger");

  const kept = await keepEarlierAttempt("story/accounting/ledger", git);

  expect(kept).toEqual({ kind: "checked-out", worktree: "/work/ledger" });
  expect(git.tipOf("story/accounting/ledger")).toBe(earlier);
  expect(git.tipOf("story/accounting/ledger-attempt-1")).toBeUndefined();
});
