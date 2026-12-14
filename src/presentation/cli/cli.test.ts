import { expect, test } from "vitest";
import type { DrainFeatureEvent } from "../../application/drain-feature/types/drain-feature-event.ts";
import type { DrainFeatureResult } from "../../application/drain-feature/types/drain-feature-result.ts";
import { runCli } from "./cli.ts";

const LEDGER = { id: "ledger", title: "Record every agent call" };
const STORY_BRANCH = "story/accounting/ledger";
const REASON =
  "the implementer's work isn't all on the host: the story branch's tree is 3f2a1c9 on the host and 8b7e6d5 in the sandbox";

test("says when a story's implementer ended out of step with the host, and why the story needs a human", async () => {
  const events: readonly DrainFeatureEvent[] = [
    { kind: "step-started", story: LEDGER, step: "implementer" },
    {
      kind: "step-ended",
      story: LEDGER,
      step: "implementer",
      call: {
        kind: "out-of-step",
        reason:
          "the story branch's tree is 3f2a1c9 on the host and 8b7e6d5 in the sandbox",
      },
    },
    {
      kind: "story-run-ended",
      story: LEDGER,
      storyBranch: STORY_BRANCH,
      outcome: { kind: "needs-human", reason: REASON },
    },
  ];
  const result: DrainFeatureResult = {
    kind: "finished",
    feature: { slug: "accounting", title: "Accounting" },
    featureBranch: "feature/accounting",
    storyRuns: [
      {
        story: LEDGER,
        storyBranch: STORY_BRANCH,
        outcome: { kind: "needs-human", reason: REASON },
      },
    ],
  };
  const stdout: string[] = [];
  const stderr: string[] = [];

  const exitCode = await runCli(["run", "accounting"], {
    drainFeature: async (_, onEvent) => {
      for (const event of events) onEvent(event);
      return result;
    },
    stdout: { write: (text) => stdout.push(text) },
    stderr: { write: (text) => stderr.push(text) },
  });

  expect({
    exitCode,
    stdout: stdout.join("").split("\n"),
    stderr: stderr.join(""),
  }).toEqual({
    exitCode: 0,
    stdout: [
      "ledger: implementer started",
      "ledger: implementer ended out of step with the host",
      `ledger: needs a human: ${REASON} (see ${STORY_BRANCH})`,
      "Accounting: 0 drained, 1 needs a human, on feature/accounting",
      "",
    ],
    stderr: "",
  });
});
