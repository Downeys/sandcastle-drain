// The AgentRunner contract's suite (.claude/rules/testing.md), for the
// feature review's agents.
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import type { AgentRunner } from "../../../src/application/contracts/agent-runner/agent-runner.ts";
import type { StorySandbox } from "../../../src/application/contracts/agent-runner/types/story-sandbox.ts";
import { FEATURE_REVIEW_SANDBOX } from "../../../src/application/feature-review/constants/feature-review-sandbox.ts";
import type { AgentCall } from "../../../src/domain/agents/agent-call/agent-call.ts";
import type { LensResult } from "../../../src/domain/agents/lens-result/lens-result.ts";
import type { Lens } from "../../../src/domain/agents/lens/lens.ts";
import type { ScratchRepo } from "../../types/scratch-repo.ts";
import { COVERING } from "./constants/covering.ts";
import { fixerInput } from "./constants/fixer-input.ts";
import { FULL_CHECKS } from "./constants/full-checks.ts";
import { lensInput } from "./constants/lens-input.ts";
import { NOTHING_FOUND } from "./constants/nothing-found.ts";
import { polisherInput } from "./constants/polisher-input.ts";
import { ROUTED } from "./constants/routed.ts";
import { SANDBOX_TIMEOUT } from "./constants/sandbox-timeout.ts";
import { SETTINGS } from "./constants/settings.ts";
import { SUBJECT } from "./constants/subject.ts";
import { onlyPrompt } from "./utils/only-prompt.ts";
import { sandcastleRunner } from "./utils/sandcastle-runner.ts";
import { taggedLens } from "./utils/tagged-lens.ts";
import { taggedPolisher } from "./utils/tagged-polisher.ts";

describe("SandcastleAgentRunner, the feature review", () => {
  test(
    "runs a lens in a copy of its own in the feature review's sandbox, and saves its transcript under the sandbox's id",
    async () => {
      const { runner, repo, stub, sandboxProvider, logs } =
        await sandcastleRunner([
          {
            promptContains: FEATURE_COMPLETENESS_TEXT,
            stream: [{ text: taggedLens(NOTHING_FOUND) }],
          },
        ]);

      const call = await featureReview(runner, repo, (sandbox) =>
        reviewFeature(sandbox, "completeness"),
      );

      const [invocation] = await stub.invocations();
      expect({
        cwd: invocation?.cwd,
        outcome: call.outcome,
        transcript: call.transcript,
      }).toEqual({
        cwd: path.join(
          sandboxProvider.root,
          "s",
          FEATURE_REVIEW_SANDBOX,
          "lenses",
          "completeness",
        ),
        outcome: { kind: "returned", result: NOTHING_FOUND, commits: 0 },
        transcript: "_feature-review/1-completeness.transcript.jsonl",
      });
      expect(
        existsSync(
          path.join(logs, "_feature-review", "1-completeness.transcript.jsonl"),
        ),
      ).toBe(true);
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the completeness lens's prompt holds the feature, its role and focus in the feature review, the feature's changes, and each full check's run, and no story",
    async () => {
      const { runner, repo, stub } = await sandcastleRunner([
        {
          promptContains: FEATURE_COMPLETENESS_TEXT,
          stream: [{ text: taggedLens(NOTHING_FOUND) }],
        },
      ]);

      await featureReview(runner, repo, (sandbox) =>
        reviewFeature(sandbox, "completeness"),
      );

      const prompt = await onlyPrompt(stub);
      for (const text of [
        FEATURE_COMPLETENESS_TEXT,
        FEATURE_BLOCK,
        "Check the feature's changes against the feature's description.",
        "`acceptance gap`",
        "`test gap`",
        "`feature description`",
        `The feature changed these files since its base commit, ${lensInput.changes.base}:\n\n- \`ledger.txt\`: +1 -0`,
        '<check name="tests">',
        "It passed. Its output:\n\n<output>\n1 passed\n</output>",
        "`previous` stays empty.",
      ]) {
        expect(prompt).toContain(text);
      }
      expect(prompt).not.toContain("<story>");
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the security lens's prompt in the feature review has the security lens's focus",
    async () => {
      const { runner, repo, stub } = await sandcastleRunner([
        {
          promptContains:
            "You are drain's security lens for the feature review.",
          stream: [{ text: taggedLens(NOTHING_FOUND) }],
        },
      ]);

      await featureReview(runner, repo, (sandbox) =>
        reviewFeature(sandbox, "security"),
      );

      const prompt = await onlyPrompt(stub);
      expect(prompt).toContain("Look for security problems in the changes");
      expect(prompt).not.toContain("<story>");
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the polisher's prompt holds the feature, each finding and the feature's changes, and asks for a subject, which its result keeps",
    async () => {
      const { runner, repo, stub } = await sandcastleRunner([
        {
          promptContains: "You are the feature review's polisher",
          commits: [
            {
              message: "fix(accounting): check the story's id",
              files: { "ledger.txt": "one checked line per agent call\n" },
            },
          ],
          stream: [{ text: taggedPolisher({ ...COVERING, subject: SUBJECT }) }],
        },
      ]);

      const call = await featureReview(runner, repo, (sandbox) =>
        sandbox.runPolisher(
          {
            feature: ACCOUNTING,
            findings: ROUTED,
            changes: lensInput.changes,
            fastChecks: polisherInput.fastChecks,
          },
          SETTINGS,
        ),
      );

      const prompt = await onlyPrompt(stub);
      for (const text of [
        FEATURE_BLOCK,
        '<finding id="security-1">',
        '<finding id="conventions-1">',
        `The feature changed these files since its base commit, ${lensInput.changes.base}:`,
        "- `types`: `npm run typecheck`",
        "never add scope",
        "`subject`",
        "<polisher-result>",
      ]) {
        expect(prompt).toContain(text);
      }
      expect(prompt).not.toContain("<story>");
      expect(call.outcome).toEqual({
        kind: "returned",
        result: { ...COVERING, subject: SUBJECT },
        commits: 1,
      });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the fixer's prompt holds the feature, the full checks and each failing check, and no story",
    async () => {
      const { runner, repo, stub } = await sandcastleRunner([
        {
          promptContains: "You are the feature review's fixer",
          stream: [{ text: "Fixed." }],
        },
      ]);

      await featureReview(runner, repo, (sandbox) =>
        sandbox.runFixer(
          {
            feature: ACCOUNTING,
            fullChecks: FULL_CHECKS,
            failing: fixerInput.failing,
          },
          SETTINGS,
        ),
      );

      const prompt = await onlyPrompt(stub);
      for (const text of [
        FEATURE_BLOCK,
        "- `types`: `npm run typecheck`\n- `tests`: `npm test`",
        '<failing-check name="tests">',
        "Don't weaken, skip or delete a test or a check",
        "no structured result",
      ]) {
        expect(prompt).toContain(text);
      }
      expect(prompt).not.toContain("<story>");
    },
    SANDBOX_TIMEOUT,
  );
});

/** The feature that the feature review's agents are told of. */
const ACCOUNTING = {
  title: "Accounting",
  description: "Keep count of every agent call's tokens and cost.",
};

/** The feature, as the feature review's prompts give it. */
const FEATURE_BLOCK =
  "<feature>\n# Accounting\n\nKeep count of every agent call's tokens and cost.\n</feature>";

/** Text that the feature review's completeness lens's prompt holds. */
const FEATURE_COMPLETENESS_TEXT =
  "You are drain's completeness lens for the feature review.";

/** The feature review's branch, which `featureReview` cuts from main. */
const FEATURE_REVIEW_BRANCH = "feature-review/accounting";

/**
 * Cuts the feature review's branch from main, opens the feature review's
 * sandbox on it, hands the sandbox to `use`, and closes it.
 */
async function featureReview<T>(
  runner: AgentRunner,
  repo: ScratchRepo,
  use: (sandbox: StorySandbox) => Promise<T>,
): Promise<T> {
  await repo.git("branch", FEATURE_REVIEW_BRANCH, "main");
  const opening = await runner.openSandbox({
    id: FEATURE_REVIEW_SANDBOX,
    branch: FEATURE_REVIEW_BRANCH,
  });
  if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
  try {
    return await use(opening.sandbox);
  } finally {
    await opening.sandbox.close();
  }
}

/**
 * Runs one of the feature review's lenses once in a copy of its own, told
 * the feature, its changes and the last story's full check runs, and removes
 * the copy.
 */
async function reviewFeature(
  sandbox: StorySandbox,
  lens: Lens,
): Promise<AgentCall<LensResult>> {
  const added = await sandbox.addLensCopies([lens]);
  if (added.kind !== "added") throw new Error(JSON.stringify(added));
  try {
    return await added.copies.runLens(
      lens,
      {
        feature: ACCOUNTING,
        round: 1,
        numberFrom: 1,
        earlier: [],
        changes: lensInput.changes,
        fullChecks: lensInput.fullChecks,
      },
      SETTINGS,
    );
  } finally {
    await added.copies.remove();
  }
}
