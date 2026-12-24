import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import { expect, test } from "vitest";
import type { CheckRun } from "../../domain/checks/check-run/check-run.ts";
import type { Finding } from "../../domain/review/finding/finding.ts";
import type { Config } from "../../domain/work/config/config.ts";
import { DEFAULT_STEPS } from "../../domain/work/config/constants/default-steps.ts";
import { FakeAgentRunner } from "../contracts/agent-runner/fakes/fake-agent-runner.ts";
import { FakeGit } from "../contracts/git/fakes/fake-git.ts";
import { callName } from "../fixtures/call-name.ts";
import { configWith } from "../fixtures/config-with.ts";
import { declinedIt } from "../fixtures/declined-it.ts";
import { DEFECT } from "../fixtures/defect.ts";
import { failing } from "../fixtures/failing.ts";
import { feature } from "../fixtures/feature.ts";
import { finding } from "../fixtures/finding.ts";
import { FIVE_HOUR_LIMIT } from "../fixtures/five-hour-limit.ts";
import { fixedIt } from "../fixtures/fixed-it.ts";
import { found } from "../fixtures/found.ts";
import { landEarlier } from "../fixtures/land-earlier.ts";
import { LEDGER } from "../fixtures/ledger.ts";
import { morningClock } from "../fixtures/morning-clock.ts";
import { PASSED_RUN } from "../fixtures/passed-run.ts";
import { polished } from "../fixtures/polished.ts";
import { polisherNoResult } from "../fixtures/polisher-no-result.ts";
import { QUIET_LENSES } from "../fixtures/quiet-lenses.ts";
import { quietRound } from "../fixtures/quiet-round.ts";
import { rateLimited } from "../fixtures/rate-limited.ts";
import { TESTS } from "../fixtures/tests.ts";
import { FEATURE_REVIEW_SANDBOX } from "./constants/feature-review-sandbox.ts";
import { featureReview } from "./feature-review.ts";

test("reviews the feature on feature-review/<slug>, cut from the feature branch, in a sandbox of its own, with every lens but UI/UX", async () => {
  const git = new FakeGit();

  const { result, runner, events } = await reviewingFeature(
    { kind: "opens" },
    { git },
  );

  const quiet = quietRound({
    heading: null,
    sandbox: FEATURE_REVIEW_SANDBOX,
    from: 1,
    uiUx: "not-in-feature-review",
    head: git.tipOf("feature/accounting"),
  });
  expect(git.tipOf("feature-review/accounting")).toBe(
    git.tipOf("feature/accounting"),
  );
  expect(runner.calls.map(callName)).toEqual([
    "opened",
    ...quiet.calls,
    "closed",
  ]);
  expect(runner.calls[0]).toEqual({
    kind: "opened",
    story: FEATURE_REVIEW_SANDBOX,
    branch: "feature-review/accounting",
  });
  expect(events.filter(({ kind }) => kind !== "agent-call-ended")).toEqual([
    {
      kind: "feature-review-started",
      featureReviewBranch: "feature-review/accounting",
    },
    ...quiet.events,
    {
      kind: "feature-review-ended",
      featureReviewBranch: "feature-review/accounting",
      featureBranch: "feature/accounting",
      outcome: { kind: "nothing-to-land" },
    },
  ]);
  expect(result).toEqual({
    featureReviewBranch: "feature-review/accounting",
    outcome: { kind: "nothing-to-land" },
    deferred: [],
    declined: [],
  });
});

test("waits out the subscription limit for a lens that hits it, as a step of no story, then resumes its session with a limit retry", async () => {
  const session = "lens-session-feature-review-security";

  const { result, runner, events } = await reviewingFeature({
    kind: "opens",
    lenses: { security: [rateLimited(0, session), found()] },
  });

  expect(
    runner.calls.flatMap((call) =>
      call.kind === "lens-retried" ? [[call.lens, call.retry]] : [],
    ),
  ).toEqual([["security", { kind: "limit-retry", session }]]);
  expect(
    events.filter(
      ({ kind }) =>
        kind === "limit-wait-started" || kind === "limit-retry-started",
    ),
  ).toEqual([
    {
      kind: "limit-wait-started",
      story: null,
      step: "security",
      limit: FIVE_HOUR_LIMIT,
      until: "2026-12-14T15:00:10.000Z",
      waitMs: 16_210_000,
    },
    { kind: "limit-retry-started", story: null, step: "security" },
  ]);
  expect(result).toMatchObject({ outcome: { kind: "nothing-to-land" } });
});

test("tells its lenses the feature, its changes since main, and the full check runs it's given", async () => {
  const git = new FakeGit();
  await landEarlier(git, "report", "Summed up the ledger.");
  const latest: CheckRun = { ...PASSED_RUN, log: "report/2-full-tests.log" };

  const { runner } = await reviewingFeature(
    { kind: "opens" },
    { git, latest: [latest] },
  );

  expect(runner.calls.filter(({ kind }) => kind === "lens-ran")).toEqual(
    QUIET_LENSES.map((lens) => ({
      kind: "lens-ran",
      story: FEATURE_REVIEW_SANDBOX,
      lens,
      input: {
        feature: { title: "Accounting", description: "Keep count." },
        round: 1,
        changes: {
          base: git.tipOf("main"),
          head: git.tipOf("feature/accounting"),
          files: [
            expect.objectContaining({ path: "ledger.txt" }),
            expect.objectContaining({ path: "report.txt" }),
          ],
        },
        fullChecks: [
          {
            check: TESTS,
            tier: "full",
            startedAt: "2026-12-14T10:32:07.000Z",
            durationMs: 1_000,
            outcome: { kind: "passed" },
            output: "",
            log: "report/2-full-tests.log",
          },
        ],
        numberFrom: 1,
        earlier: [],
      },
      settings: DEFAULT_STEPS.lenses[lens],
    })),
  );
});

test.each([
  {
    proposes: "a subject",
    subject: "fix(ledger): guard the ledger's last line",
    expected: "fix(ledger): guard the ledger's last line",
  },
  {
    proposes: "no subject",
    subject: undefined,
    expected: "Polish the feature review's findings",
  },
])(
  "polishes the findings its triage routes after setup, then runs the fix loop, with no re-review, and lands the polish as one commit on the feature branch, whose subject is the polisher's when it proposes $proposes",
  async ({ subject, expected }) => {
    const git = new FakeGit();
    const defect = finding("security", 1, "defect");

    const { result, runner, events, landed } = await reviewingFeature(
      {
        kind: "opens",
        lenses: { security: [found(defect)] },
        polisher: [
          {
            kind: "returned",
            result: {
              dispositions: [fixedIt(defect)],
              ...(subject === undefined ? {} : { subject }),
            },
            commits: 1,
          },
        ],
        whileRunning: () => {
          git.commit("feature-review/accounting", { "reviewed.txt": "1\n" });
        },
      },
      { git, config: configWith({ setup: "npm ci" }) },
    );

    expect(runner.calls.map(callName)).toEqual([
      "opened",
      "lens-copies-added",
      ...QUIET_LENSES.map(() => "lens-ran"),
      "lens-copies-removed",
      "setup-ran",
      "polished",
      "full tests",
      "closed",
    ]);
    const reviewed = runner.calls.find((call) => call.kind === "lens-ran");
    expect(runner.calls.find((call) => call.kind === "polished")).toEqual({
      kind: "polished",
      story: FEATURE_REVIEW_SANDBOX,
      input: {
        feature: { title: "Accounting", description: "Keep count." },
        findings: [defect],
        changes: reviewed?.kind === "lens-ran" && reviewed.input.changes,
        fastChecks: [],
      },
      settings: DEFAULT_STEPS.polisher,
    });
    expect(
      events.filter(({ kind }) => kind === "setup-ended").at(-1),
    ).toMatchObject({ story: null, run: { command: "npm ci" } });
    const tip = git.commitOf(git.tipOf("feature/accounting") ?? "");
    expect(tip).toMatchObject({
      parents: [landed],
      files: { "ledger.txt": "1\n", "reviewed.txt": "1\n" },
      squash: {
        kind: "feature-review",
        feature: "accounting",
        subject: expected,
        summary: "- The security lens's finding 1.",
      },
    });
    expect(result).toMatchObject({ outcome: { kind: "landed" } });
    expect(events.at(-1)).toEqual({
      kind: "feature-review-ended",
      featureReviewBranch: "feature-review/accounting",
      featureBranch: "feature/accounting",
      outcome: { kind: "landed" },
    });
  },
);

test("routes a design finding to the polisher when it's in a file the feature changed since main, in any of its stories, and defers one in any other file or in none", async () => {
  const git = new FakeGit();
  await landEarlier(git, "audit", "Kept an audit trail.");
  const inAudit = finding("completeness", 1, "design", { file: "audit.txt" });
  const inReadme = finding("completeness", 2, "design", { file: "README.md" });
  const nowhere: Finding = {
    id: "completeness-3",
    lens: "completeness",
    category: "design",
    summary: "The completeness lens's finding 3.",
    evidence: { source: "code", quote: "lines.slice(0, -1)" },
    suggestedFix: "",
  };

  const { result, runner } = await reviewingFeature(
    {
      kind: "opens",
      lenses: { completeness: [found(inAudit, inReadme, nowhere)] },
      polisher: [polished([declinedIt(inAudit)], 0)],
    },
    { git },
  );

  expect(
    runner.calls.flatMap((call) =>
      call.kind === "polished" ? [call.input.findings] : [],
    ),
  ).toEqual([[inAudit]]);
  expect(result).toMatchObject({ deferred: [inReadme, nowhere] });
});

test.each<{
  name: string;
  script: ConstructorParameters<typeof FakeAgentRunner>[0][string];
  config?: Partial<Config>;
  reason: string;
}>([
  {
    name: "fix loop fails the same way after the fixer",
    script: {
      kind: "opens",
      lenses: { security: [found(DEFECT)] },
      polisher: [polished([fixedIt(DEFECT)])],
      checks: {
        checks: {
          tests: [
            failing(1, "FAIL ledger.test.ts\n"),
            failing(1, "FAIL ledger.test.ts\n"),
          ],
        },
      },
      fixer: [{ kind: "returned", result: null, commits: 1 }],
    },
    reason:
      "the fixer's run 1 left the full checks failing the same way: tests",
  },
  {
    name: "polisher gives no valid result after its 2 result retries",
    script: {
      kind: "opens",
      lenses: { security: [found(DEFECT)] },
      polisher: [polisherNoResult(), polisherNoResult(), polisherNoResult()],
    },
    reason: "the polisher's reply has no <polisher-result> block",
  },
  {
    name: "polisher says it fixed a finding with no commit",
    script: {
      kind: "opens",
      lenses: { security: [found(DEFECT)] },
      polisher: [polished([fixedIt(DEFECT)], 0)],
    },
    reason:
      "the polisher said it fixed 1 finding, but no commit reached its branch",
  },
  {
    name: "setup fails",
    script: {
      kind: "opens",
      lenses: { security: [found(DEFECT)] },
      checks: { setup: failing(254, "npm ERR! code ENOENT\n") },
    },
    config: { setup: "npm ci" },
    reason: "its setup failed (exit 254): npm ERR! code ENOENT",
  },
  {
    name: "lens copies can't be added",
    script: {
      kind: "opens",
      lensCopies: {
        fails: "fatal: '/s/_feature-review/lenses/security' already exists",
      },
    },
    reason:
      "its lens copies couldn't be added: fatal: '/s/_feature-review/lenses/security' already exists",
  },
  {
    name: "security lens's agent call fails",
    script: {
      kind: "opens",
      lenses: {
        security: [
          { kind: "failed", reason: "claude-code exited with code 1" },
        ],
      },
    },
    reason:
      "the security lens's agent call failed: claude-code exited with code 1",
  },
  {
    name: "sandbox doesn't open",
    script: { kind: "unavailable", reason: "Docker isn't running" },
    reason: "its sandbox didn't open: Docker isn't running",
  },
])(
  "a feature review whose $name needs a human, who learns why, closes its sandbox, and lands nothing",
  async ({ script, config, reason }) => {
    const git = new FakeGit();

    const { result, runner, events, landed } = await reviewingFeature(
      script.kind === "opens"
        ? {
            ...script,
            // Its polisher and fixer commit, so there would be something to
            // land.
            whileRunning: () => {
              git.commit("feature-review/accounting", {
                "reviewed.txt": "1\n",
              });
            },
          }
        : script,
      { git, config: configWith(config ?? {}) },
    );

    const outcome = { kind: "needs-human", reason };
    expect(result).toMatchObject({ outcome });
    expect(events.at(-1)).toEqual({
      kind: "feature-review-ended",
      featureReviewBranch: "feature-review/accounting",
      featureBranch: "feature/accounting",
      outcome,
    });
    expect(git.tipOf("feature/accounting")).toBe(landed);
    expect(runner.calls.at(-1)?.kind).toBe(
      script.kind === "opens" ? "closed" : undefined,
    );
  },
);

test("lands nothing when its polisher declines every finding with no commit, and its checks pass", async () => {
  const git = new FakeGit();

  const { result, runner, landed } = await reviewingFeature(
    {
      kind: "opens",
      lenses: { security: [found(DEFECT)] },
      polisher: [polished([declinedIt(DEFECT)], 0)],
    },
    { git },
  );

  expect(runner.calls.map(callName).slice(-3)).toEqual([
    "polished",
    "full tests",
    "closed",
  ]);
  expect(git.tipOf("feature/accounting")).toBe(landed);
  expect(result).toMatchObject({ outcome: { kind: "nothing-to-land" } });
});

test("keeps a feature review branch that an earlier drain left as an attempt, says so, and cuts its branch afresh from the feature branch", async () => {
  const git = new FakeGit();
  const earlier = git.commit("feature-review/accounting", {
    "earlier.txt": "1\n",
  });

  const { result, events } = await reviewingFeature({ kind: "opens" }, { git });

  expect(events.find(({ kind }) => kind === "feature-review-started")).toEqual({
    kind: "feature-review-started",
    featureReviewBranch: "feature-review/accounting",
    keptAs: "feature-review/accounting-attempt-1",
  });
  expect(git.tipOf("feature-review/accounting-attempt-1")).toBe(earlier);
  expect(git.tipOf("feature-review/accounting")).toBe(
    git.tipOf("feature/accounting"),
  );
  expect(result).toMatchObject({ outcome: { kind: "nothing-to-land" } });
});

test.each<{
  name: string;
  before: (git: FakeGit) => void;
  whileRunning: (git: FakeGit) => void;
  reason: string;
}>([
  {
    name: "an earlier feature review branch is checked out",
    before: (git) => {
      git.commit("feature-review/accounting", { "earlier.txt": "1\n" });
      git.checkOut("feature-review/accounting", "/work/review");
    },
    whileRunning: () => {},
    reason:
      "its earlier branch, feature-review/accounting, is checked out in /work/review",
  },
  {
    name: "the feature branch moved while it ran",
    before: () => {},
    whileRunning: (git) => {
      git.commit("feature/accounting", { "hotfix.txt": "1\n" });
    },
    reason: "its polish didn't land: feature/accounting moved while it ran",
  },
  {
    name: "the feature branch was checked out while it ran",
    before: () => {},
    whileRunning: (git) => {
      git.checkOut("feature/accounting", "/work/accounting");
    },
    reason:
      "its polish didn't land: feature/accounting is checked out in /work/accounting",
  },
])(
  "a feature review needs a human, and lands nothing, when $name",
  async ({ before, whileRunning, reason }) => {
    const git = new FakeGit();
    before(git);

    const { result, events } = await reviewingFeature(
      {
        kind: "opens",
        lenses: { security: [found(DEFECT)] },
        polisher: [polished([fixedIt(DEFECT)])],
        whileRunning: () => {
          git.commit("feature-review/accounting", { "reviewed.txt": "1\n" });
          whileRunning(git);
        },
      },
      { git },
    );

    expect(result).toMatchObject({
      outcome: { kind: "needs-human", reason },
    });
    expect(
      events.filter(({ kind }) => kind.startsWith("feature-review")),
    ).toEqual([
      {
        kind: "feature-review-started",
        featureReviewBranch: "feature-review/accounting",
      },
      {
        kind: "feature-review-ended",
        featureReviewBranch: "feature-review/accounting",
        featureBranch: "feature/accounting",
        outcome: { kind: "needs-human", reason },
      },
    ]);
    expect(
      git.commitOf(git.tipOf("feature/accounting") ?? "")?.files,
    ).not.toHaveProperty("reviewed.txt");
  },
);

test.each([
  {
    checks: "pass",
    tests: [{ exitCode: 0, output: "" }],
    outcome: { kind: "landed" },
  },
  {
    checks: "fail the same way after the fixer",
    tests: [failing(1, "FAIL one\n"), failing(1, "FAIL one\n")],
    outcome: {
      kind: "needs-human",
      reason:
        "the fixer's run 1 left the full checks failing the same way: tests",
    },
  },
])(
  "keeps its deferred findings, in triage's order, and the polisher's declined ones, with its reasons, in its result, when its checks $checks",
  async ({ tests, outcome }) => {
    const git = new FakeGit();
    const slow = finding("completeness", 1, "performance");
    const gap = finding("completeness", 2, "acceptance gap");
    const unlabelled = finding("security", 1, "accessibility");
    const injection = finding("security", 2, "security");

    const { result } = await reviewingFeature(
      {
        kind: "opens",
        lenses: {
          completeness: [found(slow, gap)],
          security: [found(unlabelled, injection)],
        },
        polisher: [polished([fixedIt(gap), declinedIt(injection)])],
        checks: { checks: { tests } },
        fixer: [{ kind: "returned", result: null, commits: 1 }],
        whileRunning: () => {
          git.commit("feature-review/accounting", { "reviewed.txt": "1\n" });
        },
      },
      { git },
    );

    expect(result).toEqual({
      featureReviewBranch: "feature-review/accounting",
      outcome,
      deferred: [slow, unlabelled],
      declined: [{ finding: injection, reason: "security-2 would add scope." }],
    });
  },
);

/**
 * Reviews the accounting feature, after landing its ledger story on the
 * feature branch as an earlier drain did, in the test's git if it gives one.
 * The feature review's sandbox replays this script, under the fake config's
 * defaults unless the test gives its own, and its lenses are told the run of
 * `tests` that passed unless the test gives other full check runs. Gives
 * back the review's result, the agent runner, its events, and the feature
 * branch's tip as the review started.
 */
async function reviewingFeature(
  script: ConstructorParameters<typeof FakeAgentRunner>[0][string],
  {
    git = new FakeGit(),
    config = configWith({}),
    latest = [PASSED_RUN],
  }: {
    readonly git?: FakeGit;
    readonly config?: Config;
    readonly latest?: readonly CheckRun[];
  } = {},
) {
  await landEarlier(git, "ledger", "Recorded every agent call.");
  const landed = git.tipOf("feature/accounting");
  const runner = new FakeAgentRunner({ [FEATURE_REVIEW_SANDBOX]: script });
  const events: DrainEvent[] = [];
  const result = await featureReview(feature([LEDGER]), {
    featureBranch: "feature/accounting",
    latest,
    config,
    git,
    agentRunner: runner,
    clock: morningClock(),
    onEvent: (event) => events.push(event),
  });
  return { result, runner, events, landed };
}
