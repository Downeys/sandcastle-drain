import { expect, test } from "vitest";
import type { StoryRun } from "../../domain/drains/story-run/story-run.ts";
import { FakeStoryRunRepository } from "../contracts/story-run-repository/fakes/fake-story-run-repository.ts";
import { TESTS_PASS } from "../fixtures/tests-pass.ts";
import { savedAsItGoes } from "./saved-as-it-goes.ts";

test("saves the story run whole as each step completes, with the step after its others", async () => {
  const storyRuns = new FakeStoryRunRepository();
  const state = savedAsItGoes(storyRuns, LEDGER_RUN);

  await state.completed(TESTS_PASS);
  await state.completed(AGAIN);

  expect(storyRuns.saves).toEqual([
    { ...LEDGER_RUN, steps: [TESTS_PASS] },
    { ...LEDGER_RUN, steps: [TESTS_PASS, AGAIN] },
  ]);
});

test("saves the story run with how it ended, and the steps it completed", async () => {
  const storyRuns = new FakeStoryRunRepository();
  const state = savedAsItGoes(storyRuns, LEDGER_RUN);
  const outcome = { kind: "needs-human", reason: "the fixer gave up" } as const;

  await state.completed(TESTS_PASS);
  await state.ended(outcome);

  expect(storyRuns.saves.at(-1)).toEqual({
    ...LEDGER_RUN,
    steps: [TESTS_PASS],
    outcome,
  });
});

test("gives back the steps as last saved, without one whose save threw", async () => {
  const storyRuns = new FakeStoryRunRepository({
    rejects: new Error("The disk is full."),
    from: 2,
  });
  const state = savedAsItGoes(storyRuns, LEDGER_RUN);

  await state.completed(TESTS_PASS);
  await expect(state.completed(AGAIN)).rejects.toThrow("The disk is full.");

  expect(state.steps()).toEqual([TESTS_PASS]);
});

/** The ledger story's first story run, as it starts. */
const LEDGER_RUN: StoryRun = {
  feature: "accounting",
  story: "ledger",
  number: 1,
  storyBranch: "story/accounting/ledger",
  steps: [],
};

/** The full checks' round after the fixer's first run, as `tests` passes. */
const AGAIN = { ...TESTS_PASS, round: 1 };
