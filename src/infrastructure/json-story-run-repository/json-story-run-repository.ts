import { randomUUID } from "node:crypto";
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import * as z from "zod";
import type { StoryRunRepository } from "../../application/contracts/story-run-repository/story-run-repository.ts";
import type { StoryRunRead } from "../../application/contracts/story-run-repository/types/story-run-read.ts";
import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { Finding } from "../../domain/review/finding/finding.ts";
import type { ImplementerResult } from "../../domain/agents/implementer-result/implementer-result.ts";
import type { LensResult } from "../../domain/agents/lens-result/lens-result.ts";
import type { PolisherResult } from "../../domain/agents/polisher-result/polisher-result.ts";
import type { StoryRun } from "../../domain/drains/story-run/story-run.ts";
import type { CompletedStep } from "../../domain/drains/story-run/types/completed-step.ts";
import type { StoryRunOutcome } from "../../domain/drains/story-run-outcome/story-run-outcome.ts";
import { RUNS_FOLDER } from "../constants/runs-folder.ts";
import { excludeFolders } from "../utils/exclude-folders.ts";
import { isMissing } from "../utils/is-missing.ts";
import { STORY_RUN_FILE_SCHEMA } from "./constants/story-run-file-schema.ts";

/**
 * How many times a rename that finds its file locked is retried, after
 * waits that double from the first: about 1.3 s in all.
 */
const RENAME_RETRIES = 7;

/** The wait before a locked rename's first retry, in milliseconds. */
const FIRST_RETRY_MS = 10;

/** The codes of a file system error for a file that another process holds. */
const LOCKED = ["EPERM", "EACCES", "EBUSY"];

/** A story run's file, as it's written. */
type StoryRunFile = z.input<typeof STORY_RUN_FILE_SCHEMA>;

/**
 * Keeps each story run in a JSON file of its own (ADR 0004), in the target
 * repo's `.sandcastle-drain/runs/story-runs/<feature>/<story>/<n>.json`.
 */
export class JsonStoryRunRepository implements StoryRunRepository {
  /** The target repo. */
  readonly #root: string;
  /** The folder that holds a folder for each feature's stories. */
  readonly #folder: string;
  /**
   * The runs folder's line in info/exclude, which the first save adds. A
   * story that needs a human before its sandbox opens is saved before the
   * agent runner adds it.
   */
  #excluded: Promise<void> | undefined;

  constructor({ root }: { readonly root: string }) {
    this.#root = root;
    this.#folder = path.join(root, RUNS_FOLDER, "story-runs");
  }

  /**
   * Numbers the story run after the highest-numbered file in the story's
   * folder, without reading the files. A drain starts a story run only
   * after the tracker moves its story from ready to in progress, which the
   * tracker does only while the story is still ready, so two drains don't
   * start the same story.
   */
  readonly start = async (run: {
    readonly feature: string;
    readonly story: string;
    readonly storyBranch: string;
  }): Promise<StoryRun> => {
    const storyRun: StoryRun = {
      feature: run.feature,
      story: run.story,
      number: ((await this.#highest(run.feature, run.story)) ?? 0) + 1,
      storyBranch: run.storyBranch,
      steps: [],
    };
    await this.save(storyRun);
    return storyRun;
  };

  /**
   * Writes the whole file to a temp file beside it, flushed to the disk, and
   * renames that over the file, so a save cut short leaves the last one. A
   * temp file left by a drain that was killed mid-save is never read.
   */
  readonly save = async (storyRun: StoryRun): Promise<void> => {
    this.#excluded ??= excludeFolders(this.#root, [`${RUNS_FOLDER}/`]);
    await this.#excluded;
    const folder = this.#storyFolder(storyRun.feature, storyRun.story);
    await mkdir(folder, { recursive: true });
    const name = `${storyRun.number}.json`;
    const temp = path.join(folder, `.${name}.${randomUUID()}.tmp`);
    try {
      await writeFile(temp, `${JSON.stringify(fileOf(storyRun), null, 2)}\n`, {
        flush: true,
      });
      await renameRetrying(temp, path.join(folder, name));
    } catch (error) {
      await rm(temp, { force: true }).catch(() => undefined);
      throw error;
    }
  };

  readonly latest = async (
    feature: string,
    story: string,
  ): Promise<StoryRunRead> => {
    const number = await this.#highest(feature, story);
    if (number === undefined) return { kind: "none" };
    const file = path.join(this.#storyFolder(feature, story), `${number}.json`);
    const named = path.relative(this.#root, file);
    let json: unknown;
    try {
      json = JSON.parse(await readFile(file, "utf8"));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return {
        kind: "unreadable",
        reason: `${named} isn't JSON: ${oneLine(error.message)}`,
      };
    }
    const parsed = STORY_RUN_FILE_SCHEMA.safeParse(json);
    if (!parsed.success) {
      return {
        kind: "unreadable",
        reason: `${named} holds no story run: ${oneLine(z.prettifyError(parsed.error))}`,
      };
    }
    return { kind: "found", storyRun: parsed.data };
  };

  /** The folder of a story's story runs. */
  #storyFolder(feature: string, story: string): string {
    return path.join(this.#folder, feature, story);
  }

  /** The number of a story's highest-numbered story run, if it has one. */
  async #highest(feature: string, story: string): Promise<number | undefined> {
    let names: string[];
    try {
      names = await readdir(this.#storyFolder(feature, story));
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
    const numbers = names.flatMap((name) => {
      const match = /^(\d+)\.json$/u.exec(name);
      return match === null ? [] : [Number(match[1])];
    });
    return numbers.length === 0 ? undefined : Math.max(...numbers);
  }
}

/** A message on one line. */
function oneLine(message: string): string {
  return message.replaceAll(/\s*\n\s*/g, " ").trim();
}

/**
 * Renames a file, and retries while its target is locked. On Windows, an
 * antivirus or the indexer can hold a file that was just written for a
 * moment, and a save that fails stops the drain.
 */
async function renameRetrying(from: string, to: string): Promise<void> {
  for (let retry = 0; ; retry += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (retry === RENAME_RETRIES || !isLocked(error)) throw error;
      await sleep(FIRST_RETRY_MS * 2 ** retry);
    }
  }
}

/** Whether a file system error says another process holds the file. */
function isLocked(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    LOCKED.includes(error.code)
  );
}

/**
 * A story run as its file holds it: every key in a fixed order, whatever
 * order it was given in, and `null` for a value it doesn't have, so the file
 * reads the same from drain to drain (ADR 0008).
 */
function fileOf(storyRun: StoryRun): StoryRunFile {
  return {
    feature: storyRun.feature,
    story: storyRun.story,
    number: storyRun.number,
    storyBranch: storyRun.storyBranch,
    steps: storyRun.steps.map(stepFile),
    outcome:
      storyRun.outcome === undefined
        ? null
        : storyRunOutcomeFile(storyRun.outcome),
  };
}

/** A completed step, as `fileOf` writes it. */
function stepFile(step: CompletedStep): StoryRunFile["steps"][number] {
  switch (step.step) {
    case "implementer":
      return {
        step: step.step,
        session: step.session ?? null,
        outcome: agentCallOutcomeFile(step.outcome, implementerResultFile),
      };
    case "full-checks":
      return {
        step: step.step,
        round: step.round,
        checks: step.checks.map(({ check, outcome }) => ({
          check,
          outcome:
            outcome.kind === "passed"
              ? { kind: outcome.kind }
              : { kind: outcome.kind, exitCode: outcome.exitCode },
        })),
        fingerprint:
          step.fingerprint === undefined
            ? null
            : step.fingerprint.map(({ check, exitCode, failures }) => ({
                check,
                exitCode,
                failures: [...failures],
              })),
      };
    case "fixer":
      return {
        step: step.step,
        round: step.round,
        session: step.session ?? null,
        outcome: agentCallOutcomeFile(step.outcome, () => null),
      };
    case "review-round":
      return {
        step: step.step,
        round: step.round,
        head: step.head,
        sandboxHead: step.sandboxHead,
        lenses: step.lenses.map(({ lens, session, outcome }) => ({
          lens,
          session: session ?? null,
          outcome: agentCallOutcomeFile(outcome, lensResultFile),
        })),
        polisher: step.polisher.map(findingFile),
        deferred: step.deferred.map(findingFile),
        dropped: step.dropped.map(({ finding, because }) => ({
          finding: findingFile(finding),
          because,
        })),
        reopened: step.reopened.map(findingFile),
      };
    case "polisher":
      return {
        step: step.step,
        round: step.round,
        session: step.session ?? null,
        outcome: agentCallOutcomeFile(step.outcome, polisherResultFile),
        declined: step.declined.map(({ finding, reason }) => ({
          finding: findingFile(finding),
          reason,
        })),
      };
    default:
      throw new Error(
        `A step of an unknown kind: ${JSON.stringify(step satisfies never)}`,
      );
  }
}

/** An agent call's outcome, its result as `resultFile` writes it. */
function agentCallOutcomeFile<R, F>(
  outcome: AgentCallOutcome<R>,
  resultFile: (result: R) => F,
) {
  switch (outcome.kind) {
    case "returned":
      return {
        kind: outcome.kind,
        result: resultFile(outcome.result),
        commits: outcome.commits,
      };
    case "failed":
    case "out-of-step":
      return { kind: outcome.kind, reason: outcome.reason };
    case "ended-early":
      return {
        kind: outcome.kind,
        terminalReason: outcome.terminalReason,
        detail: outcome.detail ?? null,
      };
    case "no-result": {
      const { problem } = outcome;
      return {
        kind: outcome.kind,
        problem:
          problem.kind === "missing"
            ? { kind: problem.kind }
            : {
                kind: problem.kind,
                detail: problem.detail,
                block: problem.block,
              },
        commits: outcome.commits,
        session: outcome.session,
      };
    }
    case "rate-limited":
      return {
        kind: outcome.kind,
        limit:
          outcome.limit === undefined
            ? null
            : {
                window: outcome.limit.window,
                resetsAt: outcome.limit.resetsAt,
              },
        commits: outcome.commits,
        session: outcome.session ?? null,
      };
    default:
      throw new Error(
        `An agent call's outcome of an unknown kind: ${JSON.stringify(outcome satisfies never)}`,
      );
  }
}

/** The implementer's result, as `fileOf` writes it. */
function implementerResultFile(result: ImplementerResult) {
  const { outcome } = result;
  return {
    outcome:
      outcome.kind === "split-proposed"
        ? {
            kind: outcome.kind,
            stories: outcome.stories.map((story) => ({
              title: story.title,
              acceptanceCriteria: [...story.acceptanceCriteria],
            })),
          }
        : outcome.kind === "needs-human"
          ? { kind: outcome.kind, question: outcome.question }
          : { kind: outcome.kind },
    criteria: result.criteria.map((criterion) => ({
      criterion: criterion.criterion,
      met: criterion.met,
      evidence: criterion.evidence,
    })),
    summary: result.summary,
    subject: result.subject ?? null,
  };
}

/** A lens's result, as `fileOf` writes it. */
function lensResultFile(result: LensResult) {
  return {
    findings: result.findings.map(findingFile),
    earlier: result.earlier.map(({ id, resolved }) => ({ id, resolved })),
  };
}

/** The polisher's result, as `fileOf` writes it. */
function polisherResultFile(result: PolisherResult) {
  return {
    dispositions: result.dispositions.map(({ findingId, outcome, reason }) => ({
      findingId,
      outcome,
      reason,
    })),
    subject: result.subject ?? null,
  };
}

/** A finding, as `fileOf` writes it. */
function findingFile(finding: Finding) {
  const { evidence } = finding;
  return {
    id: finding.id,
    lens: finding.lens,
    category: finding.category,
    summary: finding.summary,
    file: finding.file ?? null,
    lines: finding.lines ?? null,
    evidence:
      evidence === undefined
        ? null
        : { source: evidence.source, quote: evidence.quote },
    suggestedFix: finding.suggestedFix,
  };
}

/** How a story run ended, as `fileOf` writes it. */
function storyRunOutcomeFile(
  outcome: StoryRunOutcome,
): NonNullable<StoryRunFile["outcome"]> {
  return outcome.kind === "drained"
    ? {
        kind: outcome.kind,
        summary: outcome.summary,
        subject: outcome.subject ?? null,
      }
    : { kind: outcome.kind, reason: outcome.reason };
}
