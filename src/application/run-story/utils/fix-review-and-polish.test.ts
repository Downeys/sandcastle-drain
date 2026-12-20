import { expect, test } from "vitest";
import type { AgentCallOutcome } from "../../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import { LENSES } from "../../../domain/agents/lens/constants/lenses.ts";
import type { Lens } from "../../../domain/agents/lens/lens.ts";
import type { LensResult } from "../../../domain/agents/lens-result/lens-result.ts";
import type { Category } from "../../../domain/review/category/category.ts";
import type { Config } from "../../../domain/work/config/config.ts";
import { DEFAULT_STEPS } from "../../../domain/work/config/constants/default-steps.ts";
import { fakeStorySandbox } from "../../contracts/agent-runner/fakes/fake-story-sandbox.ts";
import { FakeGit } from "../../contracts/git/fakes/fake-git.ts";
import type { DrainFeatureEvent } from "../../drain-feature/types/drain-feature-event.ts";
import { callName } from "../../fixtures/call-name.ts";
import { commitsEach } from "../../fixtures/commits-each.ts";
import { configWith } from "../../fixtures/config-with.ts";
import { declinedIt } from "../../fixtures/declined-it.ts";
import { DEFECT } from "../../fixtures/defect.ts";
import { failing } from "../../fixtures/failing.ts";
import { finding } from "../../fixtures/finding.ts";
import { FIXED } from "../../fixtures/fixed.ts";
import { fixedIt } from "../../fixtures/fixed-it.ts";
import { fixerCall } from "../../fixtures/fixer-call.ts";
import { found } from "../../fixtures/found.ts";
import { LEDGER } from "../../fixtures/ledger.ts";
import { LEDGER_SANDBOX } from "../../fixtures/ledger-sandbox.ts";
import { PASSING } from "../../fixtures/passing.ts";
import { polished } from "../../fixtures/polished.ts";
import { QUIET_LENSES } from "../../fixtures/quiet-lenses.ts";
import { storyRunStateInMemory } from "../../fixtures/story-run-state-in-memory.ts";
import { TESTS } from "../../fixtures/tests.ts";
import { fixReviewAndPolish } from "./fix-review-and-polish.ts";

test.each([
  {
    changed: "src/ui/button.tsx",
    lenses: LENSES,
    notApplicable: [],
  },
  {
    changed: "ledger.txt",
    lenses: QUIET_LENSES,
    notApplicable: [{ lens: "ui-ux", because: "no-ui-file-changed" }],
  },
])(
  "reviews a story that changed $changed with the UI/UX lens only when a changed file matches one of the UI globs, and says which lenses don't apply",
  async ({ changed, lenses, notApplicable }) => {
    const git = new FakeGit();

    const { runner, events } = await afterImplementer(
      {
        whileRunning: () => {
          git.commit("story/accounting/ledger", { [changed]: "1\n" });
        },
      },
      { git, config: configWith({ uiFiles: ["src/ui/**"] }) },
    );

    expect({
      added: runner.calls.find(({ kind }) => kind === "lens-copies-added"),
      started: events.find(({ kind }) => kind === "review-round-started"),
    }).toEqual({
      added: { kind: "lens-copies-added", story: "ledger", lenses },
      started: {
        kind: "review-round-started",
        story: HEADING,
        round: 1,
        lenses,
        notApplicable,
      },
    });
  },
);

test.each<[Category, string]>([
  ["acceptance gap", "README.md"],
  ["defect", "README.md"],
  ["security", "README.md"],
  ["convention", "README.md"],
  ["test gap", "README.md"],
  ["design", "ledger.txt"],
])(
  "polishes a finding of category %s in %s that its review round routes to the polisher, runs the fix loop again, re-reviews what the polish changed, and ends green with the polish's commit on the story branch",
  async (category, file) => {
    const git = new FakeGit();
    const routed = finding("security", 1, category, { file });

    const { result, runner } = await afterImplementer(
      {
        whileRunning: commitsEach(git),
        lenses: { security: [found(routed)] },
        polisher: [polished([fixedIt(routed)])],
      },
      { git },
    );

    expect(runner.calls.map(callName)).toEqual([
      "opened",
      "full tests",
      "lens-copies-added",
      ...QUIET_LENSES.map(() => "lens-ran"),
      "lens-copies-removed",
      "polished",
      "full tests",
      // The re-review: conventions, and security, whose finding the polisher
      // got. It routes nothing.
      "lens-copies-added",
      "lens-ran",
      "lens-ran",
      "lens-copies-removed",
    ]);
    expect(result).toMatchObject({ kind: "green" });
    expect(
      git.commitOf(git.tipOf("story/accounting/ledger") ?? "")?.files,
    ).toMatchObject({ "ledger.txt": "1\n", "polished.txt": "2\n" });
  },
);

test("a story whose full checks fail after its polish, and fail the same way after the fixer, needs a human", async () => {
  const git = new FakeGit();

  const { result, runner } = await afterImplementer(
    {
      whileRunning: commitsEach(git),
      checks: {
        checks: {
          tests: [
            PASSING,
            failing(1, "FAIL ledger.test.ts\n"),
            failing(1, "FAIL ledger.test.ts\n"),
          ],
        },
      },
      lenses: { security: [found(DEFECT)] },
      polisher: [polished([fixedIt(DEFECT)])],
      fixer: [FIXED],
    },
    { git },
  );

  expect(runner.calls.map(callName).slice(-5)).toEqual([
    "lens-copies-removed",
    "polished",
    "full tests",
    "fixed",
    "full tests",
  ]);
  expect(result).toEqual({
    kind: "needs-human",
    reason:
      "the fixer's run 1 left the full checks failing the same way: tests",
  });
});

test("starts a fresh fix loop after the polish: a new fixer session, with its own 5 runs, and its full checks' rounds from 0", async () => {
  const { result, runner, events, state } = await afterImplementer({
    checks: {
      checks: {
        tests: [
          failing(1, "FAIL one\n"),
          PASSING,
          failing(1, "FAIL two\n"),
          PASSING,
        ],
      },
    },
    fixer: [fixerCall(2, FIXED, "fixer-session-1"), FIXED],
    lenses: { security: [found(DEFECT)] },
    polisher: [polished([fixedIt(DEFECT)])],
  });

  expect(runner.calls.map(callName)).toEqual([
    "opened",
    "full tests",
    "fixed",
    "full tests",
    "lens-copies-added",
    ...QUIET_LENSES.map(() => "lens-ran"),
    "lens-copies-removed",
    "polished",
    "full tests",
    "fixed",
    "full tests",
  ]);
  expect(
    runner.calls.flatMap((call) =>
      call.kind === "fixed"
        ? [call.input.failing.map(({ output }) => output)]
        : [],
    ),
  ).toEqual([["FAIL one\n"], ["FAIL two\n"]]);
  expect(
    events.flatMap((event) =>
      event.kind === "step-started" && event.step === "fixer"
        ? [event.run]
        : [],
    ),
  ).toEqual([
    { number: 1, of: 5 },
    { number: 1, of: 5 },
  ]);
  expect(
    state
      .steps()
      .map((step) =>
        "round" in step ? `${step.step} ${step.round}` : step.step,
      ),
  ).toEqual([
    "full-checks 0",
    "fixer 1",
    "full-checks 1",
    "review-round 1",
    "polisher 1",
    "full-checks 0",
    "fixer 1",
    "full-checks 1",
  ]);
  expect(result).toMatchObject({ kind: "green" });
});

test("re-reviews what the polish changed, each lens in a new agent call told its round, the changes since the commit the previous round reviewed, its earlier findings with the polisher's dispositions, and its first number", async () => {
  const git = new FakeGit();
  const gap = finding("completeness", 1, "acceptance gap");
  const suggestion = finding("completeness", 2, "suggestion");
  const injection = finding("security", 1, "security");

  const { result, runner } = await afterImplementer(
    {
      whileRunning: commitsEach(git),
      lenses: {
        completeness: [found(gap, suggestion)],
        security: [found(injection)],
      },
      polisher: [polished([fixedIt(gap), declinedIt(injection)])],
    },
    { git },
  );

  const told = (lens: Lens, numberFrom: number, earlier: unknown) => ({
    kind: "lens-ran",
    story: "ledger",
    lens,
    input: {
      story: LEDGER,
      round: 2,
      // The polish's changes, from the commit the lens copies of round 1
      // were cut from.
      changes: {
        base: "sandbox-head-ledger-1",
        head: git.tipOf("story/accounting/ledger"),
        files: [
          {
            kind: "text",
            path: "polished.txt",
            added: 1,
            deleted: 0,
            diff: "diff --git a/polished.txt b/polished.txt\n--- /dev/null\n+++ b/polished.txt\n+2\n",
          },
        ],
      },
      // The fix loop's run after the polish.
      fullChecks: [
        {
          check: TESTS,
          tier: "full",
          startedAt: "2026-12-14T10:32:07.000Z",
          durationMs: 1_000,
          outcome: { kind: "passed" },
          output: "",
          log: "ledger/6-full-tests.log",
        },
      ],
      numberFrom,
      earlier,
    },
    settings: DEFAULT_STEPS.lenses[lens],
  });
  const lensCalls = runner.calls.filter(({ kind }) => kind.startsWith("lens-"));
  expect(lensCalls.slice(lensCalls.length / 2)).toEqual([
    {
      kind: "lens-copies-added",
      story: "ledger",
      lenses: ["completeness", "conventions", "security"],
    },
    told("completeness", 3, [{ finding: gap, disposition: fixedIt(gap) }]),
    told("conventions", 1, []),
    told("security", 2, [
      { finding: injection, disposition: declinedIt(injection) },
    ]),
    { kind: "lens-copies-removed", story: "ledger" },
  ]);
  expect(result).toMatchObject({ kind: "green" });
});

test("re-runs conventions, security and each lens the polisher got a finding of, and leaves out every other lens of the config, UI/UX included", async () => {
  const git = new FakeGit();
  const gap = finding("completeness", 1, "acceptance gap");

  const { events } = await afterImplementer(
    {
      whileRunning: (step) => {
        if (step === "implementer") {
          git.commit("story/accounting/ledger", {
            "ledger.txt": "1\n",
            "src/ui/ledger.tsx": "<Ledger />\n",
          });
        }
        if (step === "polisher") {
          git.commit("story/accounting/ledger", { "polished.txt": "1\n" });
        }
      },
      lenses: { completeness: [found(gap)] },
      polisher: [polished([fixedIt(gap)])],
    },
    { git, config: configWith({ uiFiles: ["src/ui/**"] }) },
  );

  expect(events.filter(({ kind }) => kind === "review-round-started")).toEqual([
    {
      kind: "review-round-started",
      story: HEADING,
      round: 1,
      lenses: LENSES,
      notApplicable: [],
    },
    {
      kind: "review-round-started",
      story: HEADING,
      round: 2,
      lenses: ["completeness", "conventions", "security"],
      notApplicable: [{ lens: "ui-ux", because: "nothing-routed" }],
    },
  ]);
});

test("ends green after one polish when its re-review sends the polisher nothing", async () => {
  const git = new FakeGit();
  const unproven = finding("security", 2, "defect", { proven: false });
  const slow = finding("conventions", 1, "performance");

  const { result, runner, state } = await afterImplementer(
    {
      whileRunning: commitsEach(git),
      lenses: {
        conventions: [found(), found(slow)],
        security: [found(DEFECT), found(unproven)],
      },
      polisher: [polished([fixedIt(DEFECT)])],
    },
    { git },
  );

  expect(runner.calls.filter(({ kind }) => kind === "polished")).toHaveLength(
    1,
  );
  expect(state.steps().at(-1)).toMatchObject({
    step: "review-round",
    round: 2,
    polisher: [],
    deferred: [slow],
    dropped: [{ finding: unproven, because: "no-evidence" }],
    reopened: [],
  });
  expect(result).toMatchObject({ kind: "green" });
});

test("re-reviews a story at most twice: the third round's findings are polished and checked, but not reviewed again", async () => {
  const git = new FakeGit();
  const defects = [1, 2, 3].map((n) => finding("security", n, "defect"));

  const { result, runner } = await afterImplementer(
    {
      whileRunning: commitsEach(git),
      lenses: { security: defects.map((defect) => found(defect)) },
      polisher: defects.map((defect) => polished([fixedIt(defect)])),
    },
    { git },
  );

  const reReview = [
    "lens-copies-added",
    "lens-ran",
    "lens-ran",
    "lens-copies-removed",
    "polished",
    "full tests",
  ];
  expect(runner.calls.map(callName)).toEqual([
    "opened",
    "full tests",
    "lens-copies-added",
    ...QUIET_LENSES.map(() => "lens-ran"),
    "lens-copies-removed",
    "polished",
    "full tests",
    ...reReview,
    ...reReview,
  ]);
  expect(result).toMatchObject({ kind: "green" });
  expect(
    git.commitOf(git.tipOf("story/accounting/ledger") ?? "")?.files,
  ).toMatchObject({ "polished.txt": "4\n" });
});

test("runs no re-review when nothing changed since the previous round: the polisher declined everything, with no commit, and the fix loop changed nothing", async () => {
  const git = new FakeGit();

  const { result, runner, events, state } = await afterImplementer(
    {
      whileRunning: (step) => {
        if (step === "implementer") {
          git.commit("story/accounting/ledger", { "ledger.txt": "1\n" });
        }
      },
      lenses: { security: [found(DEFECT)] },
      polisher: [polished([declinedIt(DEFECT)], 0)],
    },
    { git },
  );

  expect({
    copies: runner.calls.filter(({ kind }) => kind === "lens-copies-added")
      .length,
    rounds: events.filter(({ kind }) => kind.startsWith("review-round")).length,
    saved: state.steps().filter(({ step }) => step === "review-round").length,
    outcome: result.kind,
  }).toEqual({ copies: 1, rounds: 2, saved: 1, outcome: "green" });
});

test("reopens a finding the polisher said it fixed that its lens reports unresolved, and sends it to the next polish under its id, but not one it declined", async () => {
  const git = new FakeGit();
  const naming = finding("conventions", 1, "convention");

  const { result, runner, events, state } = await afterImplementer(
    {
      whileRunning: commitsEach(git),
      lenses: {
        conventions: [found(naming), unresolved("conventions-1")],
        security: [found(DEFECT), unresolved("security-1")],
      },
      polisher: [
        polished([declinedIt(naming), fixedIt(DEFECT)]),
        polished([fixedIt(DEFECT)]),
      ],
    },
    { git },
  );

  const rounds = state.steps().filter(({ step }) => step === "review-round");
  expect(rounds[1]).toMatchObject({
    round: 2,
    polisher: [],
    deferred: [],
    dropped: [],
    reopened: [DEFECT],
  });
  expect(
    events.filter(({ kind }) => kind === "review-round-ended")[1],
  ).toMatchObject({ round: 2, reopened: [DEFECT] });
  expect(
    runner.calls.flatMap((call) =>
      call.kind === "polished" ? [call.input.findings] : [],
    ),
  ).toEqual([[naming, DEFECT], [DEFECT]]);
  expect(result).toMatchObject({ kind: "green" });
});

test("numbers a lens's findings in each re-review on from every finding it returned in earlier rounds, triaged anywhere, but not its reopened ones", async () => {
  const git = new FakeGit();

  const { runner } = await afterImplementer(
    {
      whileRunning: commitsEach(git),
      lenses: {
        security: [
          found(
            finding("security", 1, "defect"),
            finding("security", 2, "suggestion"),
          ),
          {
            kind: "returned",
            result: {
              findings: [finding("security", 3, "defect")],
              previous: [{ id: "security-1", resolved: false }],
            },
            commits: 0,
          },
        ],
      },
      polisher: [
        polished([fixedIt(finding("security", 1, "defect"))]),
        polished([
          fixedIt(finding("security", 3, "defect")),
          fixedIt(finding("security", 1, "defect")),
        ]),
      ],
    },
    { git },
  );

  const numbers = (lens: Lens) =>
    runner.calls.flatMap((call) =>
      call.kind === "lens-ran" && call.lens === lens
        ? [call.input.numberFrom]
        : [],
    );
  expect({
    security: numbers("security"),
    conventions: numbers("conventions"),
  }).toEqual({ security: [1, 3, 4], conventions: [1, 1, 1] });
});

test("in a re-review, tells the polisher the story's whole changes, and routes it a design finding in a file the story changed before the round", async () => {
  const git = new FakeGit();
  // ledger.txt changed in the implementer's commit, before round 2.
  const design = finding("security", 2, "design", { file: "ledger.txt" });

  const { runner, state } = await afterImplementer(
    {
      whileRunning: commitsEach(git),
      lenses: { security: [found(DEFECT), found(design)] },
      polisher: [polished([fixedIt(DEFECT)]), polished([fixedIt(design)])],
    },
    { git },
  );

  const polishes = runner.calls.flatMap((call) =>
    call.kind === "polished" ? [call.input] : [],
  );
  const reReviewed = runner.calls.flatMap((call) =>
    call.kind === "lens-ran" && call.input.round === 2 ? [call.input] : [],
  );
  expect({
    findings: polishes[1]?.findings,
    files: polishes[1]?.changes.files.map(({ path }) => path),
    head: polishes[1]?.changes.head,
    reviewed: reReviewed[0]?.changes.files.map(({ path }) => path),
  }).toEqual({
    findings: [design],
    files: ["ledger.txt", "polished.txt"],
    head: reReviewed[0]?.changes.head,
    reviewed: ["polished.txt"],
  });
  expect(
    state.steps().filter(({ step }) => step === "review-round")[1],
  ).toMatchObject({ round: 2, polisher: [design], deferred: [] });
});

test("saves each step of a re-reviewed story in order, each review round with the story branch's tip it reviewed and the sandbox's commit its copies were cut from", async () => {
  const git = new FakeGit();
  const tips: string[] = [];
  const commits = commitsEach(git);

  const { state } = await afterImplementer(
    {
      whileRunning: () => {
        commits();
        tips.push(git.tipOf("story/accounting/ledger") ?? "");
      },
      lenses: { security: [found(DEFECT)] },
      polisher: [polished([fixedIt(DEFECT)])],
    },
    { git },
  );

  const steps = state.steps();
  expect(
    steps.map((step) =>
      "round" in step ? `${step.step} ${step.round}` : step.step,
    ),
  ).toEqual([
    "full-checks 0",
    "review-round 1",
    "polisher 1",
    "full-checks 0",
    "review-round 2",
  ]);
  expect(
    steps.flatMap((step) =>
      step.step === "review-round" ? [[step.head, step.sandboxHead]] : [],
    ),
  ).toEqual([
    [tips[0], "sandbox-head-ledger-1"],
    [tips[1], "sandbox-head-ledger-2"],
  ]);
});

test("a story whose lens has a problem in a re-review needs a human", async () => {
  const git = new FakeGit();

  const { result } = await afterImplementer(
    {
      whileRunning: commitsEach(git),
      lenses: {
        security: [
          found(DEFECT),
          { kind: "failed", reason: "claude-code exited with code 1" },
        ],
      },
      polisher: [polished([fixedIt(DEFECT)])],
    },
    { git },
  );

  expect(result).toEqual({
    kind: "needs-human",
    reason:
      "the security lens's agent call failed: claude-code exited with code 1",
  });
});

test("runs no review round for a story whose fix loop needs a human", async () => {
  const { runner } = await afterImplementer({
    checks: {
      checks: {
        tests: [
          failing(1, "FAIL ledger.test.ts\n"),
          failing(1, "FAIL ledger.test.ts\n"),
        ],
      },
    },
    fixer: [FIXED],
  });

  expect(runner.calls.map(callName)).toEqual([
    "opened",
    "full tests",
    "fixed",
    "full tests",
  ]);
});

/** The ledger story's heading, which its events carry. */
const HEADING = { id: "ledger", title: "Story ledger" };

/**
 * A lens's agent call in a re-review that found nothing new, and reported
 * its earlier finding with this id unresolved.
 */
function unresolved(id: string): AgentCallOutcome<LensResult> {
  return {
    kind: "returned",
    result: { findings: [], previous: [{ id, resolved: false }] },
    commits: 0,
  };
}

/**
 * Runs the ledger story's steps after its implementer, in its sandbox, which
 * replays this script, under the fake config's defaults unless the test
 * gives its own. Its story branch is cut from the accounting feature branch,
 * cut from main, in the test's git if it gives one. The script's
 * `whileRunning` runs once first, as it ran during the implementer's agent
 * call. Gives back how the steps ended, the sandbox's runner, its events,
 * and its state.
 */
async function afterImplementer(
  script: Parameters<typeof fakeStorySandbox>[0],
  {
    git = new FakeGit(),
    config = configWith({}),
  }: { readonly git?: FakeGit; readonly config?: Config } = {},
) {
  await git.createBranch("feature/accounting", "main");
  await git.createBranch("story/accounting/ledger", "feature/accounting");
  script.whileRunning?.("implementer");
  const { sandbox, runner } = await fakeStorySandbox(script, LEDGER_SANDBOX);
  const state = storyRunStateInMemory();
  const events: DrainFeatureEvent[] = [];
  const result = await fixReviewAndPolish(sandbox, {
    story: LEDGER,
    storyBranch: "story/accounting/ledger",
    featureBranch: "feature/accounting",
    config,
    git,
    state,
    onEvent: (event) => events.push(event),
  });
  return { result, runner, events, state };
}
