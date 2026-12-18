import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  claudeCode,
  createSandbox,
  type AgentProvider,
  type Sandbox,
  type SandboxRunResult,
} from "@ai-hero/sandcastle";
import type { ZodType } from "zod";
import type { AgentRunner } from "../../application/contracts/agent-runner/agent-runner.ts";
import type { FixerInput } from "../../application/contracts/agent-runner/types/fixer-input.ts";
import type { FixerResume } from "../../application/contracts/agent-runner/types/fixer-resume.ts";
import type { ImplementerInput } from "../../application/contracts/agent-runner/types/implementer-input.ts";
import type { ResultRetry } from "../../application/contracts/agent-runner/types/result-retry.ts";
import type { SandboxOpening } from "../../application/contracts/agent-runner/types/sandbox-opening.ts";
import type { AgentCall } from "../../domain/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../domain/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../domain/implementer-result/implementer-result.ts";
import type { StepSettings } from "../../domain/step-settings/step-settings.ts";
import type { Step } from "../../domain/types/step.ts";
import { RUNS_FOLDER } from "../constants/runs-folder.ts";
import { SandcastleCheckRunner } from "../sandcastle-check-runner/sandcastle-check-runner.ts";
import { excludeFolders } from "../utils/exclude-folders.ts";
import { BRING_BACK_AGENT } from "./constants/bring-back-agent.ts";
import { IMPLEMENTER_RESULT_SCHEMA } from "./constants/implementer-result-schema.ts";
import { LEFTOVERS_FILE } from "./constants/leftovers-file.ts";
import { PRE_COMPACT_HOOK } from "./constants/pre-compact-hook.ts";
import type { ModelUsage } from "./types/model-usage.ts";
import type { ResultEvent } from "./types/result-event.ts";
import type { SandboxProviderFactory } from "./types/sandbox-provider-factory.ts";
import { asAgentCall } from "./utils/as-agent-call.ts";
import { fixerPrompt } from "./utils/fixer-prompt.ts";
import { fixerResumedPrompt } from "./utils/fixer-resumed-prompt.ts";
import { implementerPrompt } from "./utils/implementer-prompt.ts";
import { parseTagged } from "./utils/parse-tagged.ts";
import { resultRetryPrompt } from "./utils/result-retry-prompt.ts";
import { thisCallSpend } from "./utils/this-call-spend.ts";
import { watchingStream } from "./utils/watching-stream.ts";
import { withCleanTree } from "./utils/with-clean-tree.ts";

/** The tag of the block that holds the implementer's structured result. */
const IMPLEMENTER_TAG = "implementer-result";

/**
 * The folders in the target repo that drain's sandboxes write to, as
 * info/exclude names them: sandcastle's, and drain's logs.
 */
const EXCLUDED_FOLDERS = [".sandcastle/", `${RUNS_FOLDER}/`];

/** The most of an error's message that a failed agent call's reason keeps. */
const REASON_LENGTH = 300;

/**
 * Prints the patch that drain's clean-tree wrapper saved in the sandbox, in
 * base64, and removes it. Providers decode a command's output as UTF-8, and
 * base64 keeps a patch's bytes exact. Plain `base64`, since macOS's has no
 * `-w`, and Node skips the line breaks.
 */
const COLLECT_LEFTOVERS = `drain_patch="$(git rev-parse --absolute-git-dir)/${LEFTOVERS_FILE}" || exit 1
if [ -f "$drain_patch" ]; then base64 < "$drain_patch" && rm -f "$drain_patch"; fi`;

/** sandcastle's errors for a sync to the host that failed. */
const SYNC_ERRORS = ["SyncError", "SyncOutPathError"];

/** How many characters of a tree's id a reason gives. */
const SHORT_ID = 7;

/** A story's open sandbox, and what the runner keeps about it. */
type OpenSandbox = {
  readonly sandbox: Sandbox;
  /** The target repo. */
  readonly root: string;
  /** The story's id. */
  readonly story: string;
  /** The story branch. */
  readonly branch: string;
  /** The commit at `HEAD` in the sandbox when it opened. */
  readonly openingHead: string;
  /** The story run's logs folder, in the drain's folder. */
  readonly logs: string;
  /** The runner's clock. */
  readonly now: () => Date;
  /**
   * How many agent calls and check runs the sandbox has run so far, which
   * number their transcripts and logs in one sequence.
   */
  runs: number;
  /**
   * The latest `modelUsage` of each session in the sandbox, by session id,
   * for a call whose `result` event lacks its own usage (ADR 0008).
   */
  readonly sessionUsage: Map<string, ModelUsage>;
};

/** What an agent call came to, before drain reads its result. */
type CallEnd =
  | { readonly kind: "ran"; readonly run: SandboxRunResult }
  | Extract<
      AgentCallOutcome<never>,
      { readonly kind: "failed" | "ended-early" | "out-of-step" }
    >;

/**
 * Runs a story's agents through sandcastle (ADR 0001), each story in a
 * sandbox of its own, which sandcastle opens on a host worktree of the story
 * branch in the target repo's `.sandcastle/worktrees/`.
 */
export class SandcastleAgentRunner implements AgentRunner {
  readonly #root: string;
  readonly #sandboxProvider: SandboxProviderFactory;
  readonly #logs: string;
  readonly #now: () => Date;
  #excluded: Promise<void> | undefined;

  constructor({
    root,
    sandboxProvider,
    logs,
    now,
  }: {
    readonly root: string;
    readonly sandboxProvider: SandboxProviderFactory;
    /**
     * The drain's folder, which holds a folder for each story run's
     * transcripts and patches. It's made when one is first written.
     */
    readonly logs: string;
    /** The clock that times each agent call. */
    readonly now: () => Date;
  }) {
    this.#root = root;
    this.#sandboxProvider = sandboxProvider;
    this.#logs = logs;
    this.#now = now;
  }

  readonly openSandbox = async (story: {
    readonly id: string;
    readonly branch: string;
  }): Promise<SandboxOpening> => {
    this.#excluded ??= excludeFolders(this.#root, EXCLUDED_FOLDERS);
    await this.#excluded;
    let sandbox: Sandbox;
    try {
      sandbox = await createSandbox({
        branch: story.branch,
        cwd: this.#root,
        sandbox: this.#sandboxProvider.forStory(story.id),
      });
    } catch (error) {
      // Such as a story branch that's checked out in another worktree, or
      // whose worktree folder another branch holds.
      if (isTagged(error, ["WorktreeError"])) {
        return {
          kind: "unavailable",
          reason: error.message.split("\n", 1)[0] ?? "",
        };
      }
      throw error;
    }
    let openingHead: string;
    try {
      openingHead = await headOf(sandbox);
    } catch (error) {
      // A sandbox that can't read its HEAD is broken.
      await sandbox.close();
      throw error;
    }
    const open: OpenSandbox = {
      sandbox,
      root: this.#root,
      story: story.id,
      branch: story.branch,
      openingHead,
      logs: path.join(this.#logs, story.id),
      now: this.#now,
      runs: 0,
      sessionUsage: new Map(),
    };
    return {
      kind: "opened",
      sandbox: {
        runImplementer: (input, settings) =>
          runImplementer(open, input, settings),
        retryImplementer: (retry, settings) =>
          retryImplementer(open, retry, settings),
        runFixer: (input, settings) => runFixer(open, input, settings),
        resumeFixer: (resume, settings) => resumeFixer(open, resume, settings),
        checks: new SandcastleCheckRunner({
          sandbox,
          story: story.id,
          logs: open.logs,
          now: this.#now,
          numbered: () => (open.runs += 1),
        }),
        close: async () => {
          await sandbox.close();
        },
      },
    };
  };
}

async function runImplementer(
  open: OpenSandbox,
  input: ImplementerInput,
  settings: StepSettings,
): Promise<AgentCall<ImplementerResult>> {
  return structuredCall(open, {
    step: "implementer",
    tag: IMPLEMENTER_TAG,
    schema: IMPLEMENTER_RESULT_SCHEMA,
    agent: agentFor(settings),
    // An inline prompt reaches the agent as it is. A prompt file would have
    // sandcastle fill {{KEY}}s and run !`commands` in the story's text.
    prompt: await implementerPrompt(input),
  });
}

/**
 * A result retry of the implementer's (ADR 0004). drain passes `--resume`
 * itself, and Claude finds the session in the story's Claude folder.
 * sandcastle's own `resumeSession` would first look for the session's file
 * on the host, where an isolated provider never puts it.
 */
async function retryImplementer(
  open: OpenSandbox,
  retry: ResultRetry,
  settings: StepSettings,
): Promise<AgentCall<ImplementerResult>> {
  return structuredCall(open, {
    step: "implementer",
    tag: IMPLEMENTER_TAG,
    schema: IMPLEMENTER_RESULT_SCHEMA,
    agent: agentFor(settings, ["--resume", retry.session]),
    prompt: resultRetryPrompt(IMPLEMENTER_TAG, retry),
  });
}

/** The fix loop's first fixer call (ADR 0004). */
async function runFixer(
  open: OpenSandbox,
  input: FixerInput,
  settings: StepSettings,
): Promise<AgentCall<null>> {
  return plainCall(open, {
    step: "fixer",
    agent: agentFor(settings),
    prompt: await fixerPrompt(input),
  });
}

/**
 * A fixer's call that resumes the session of the fix loop's previous fixer
 * call, as a result retry resumes the implementer's.
 */
async function resumeFixer(
  open: OpenSandbox,
  resume: FixerResume,
  settings: StepSettings,
): Promise<AgentCall<null>> {
  return plainCall(open, {
    step: "fixer",
    agent: agentFor(settings, ["--resume", resume.session]),
    prompt: await fixerResumedPrompt(resume),
  });
}

/**
 * Claude Code with a step's settings (ADR 0004, ADR 0007): its model and
 * effort, its limits when they're set, and in its `--settings` the
 * compaction window and the `PreCompact` hook. Without `--effort`, Claude
 * Code runs at `medium`, and without a window it picks its own.
 */
function agentFor(
  settings: StepSettings,
  extraArgs?: readonly string[],
): AgentProvider {
  const { model, effort, maxTurns, maxBudgetUsd, compactAt } = settings;
  return claudeCode(model, {
    effort,
    ...(maxTurns === undefined ? {} : { maxTurns }),
    ...(maxBudgetUsd === undefined ? {} : { maxBudgetUsd }),
    config: {
      autoCompactWindow: compactAt,
      hooks: {
        PreCompact: [
          { hooks: [{ type: "command", command: PRE_COMPACT_HOOK }] },
        ],
      },
    },
    ...(extraArgs === undefined ? {} : { extraArgs }),
  });
}

/**
 * Runs an agent call that ends with a structured result, and reads the
 * result as every step's is read (ADR 0004): the last block tagged for the
 * step, checked against the step's schema. It gives back the call with what
 * it took (ADR 0008).
 */
async function structuredCall<R>(
  open: OpenSandbox,
  {
    tag,
    schema,
    ...call
  }: {
    readonly step: Step;
    readonly tag: string;
    readonly schema: ZodType<R>;
    readonly agent: AgentProvider;
    readonly prompt: string;
  },
): Promise<AgentCall<R>> {
  return callWithFigures(open, call, (end) => outcomeOf(end, tag, schema));
}

/**
 * Runs an agent call that gives no structured result, such as the fixer's.
 * What it comes to is its commits. It gives back the call with what it took
 * (ADR 0008).
 */
async function plainCall(
  open: OpenSandbox,
  call: {
    readonly step: Step;
    readonly agent: AgentProvider;
    readonly prompt: string;
  },
): Promise<AgentCall<null>> {
  return callWithFigures(open, call, (end) =>
    end.kind === "ran"
      ? { kind: "returned", result: null, commits: end.run.commits.length }
      : end,
  );
}

/**
 * Runs an agent call, reads what it came to with `read`, and gives back the
 * call with what it took (ADR 0008).
 */
async function callWithFigures<R>(
  open: OpenSandbox,
  {
    step,
    agent,
    prompt,
  }: {
    readonly step: Step;
    readonly agent: AgentProvider;
    readonly prompt: string;
  },
  read: (end: CallEnd) => AgentCallOutcome<R>,
): Promise<AgentCall<R>> {
  const call = await runCall(open, { agent, prompt, step });
  const { result } = call;
  const session = result?.sessionId;
  const spend =
    result === undefined
      ? undefined
      : thisCallSpend(
          result,
          session === undefined ? undefined : open.sessionUsage.get(session),
        );
  if (session !== undefined && result?.modelUsage !== undefined) {
    open.sessionUsage.set(session, result.modelUsage);
  }
  return {
    outcome: read(call.end),
    startedAt: call.startedAt,
    durationMs: call.durationMs,
    ...spend,
    ...(result?.turns === undefined ? {} : { turns: result.turns }),
    ...(result?.terminalReason === undefined
      ? {}
      : { terminalReason: result.terminalReason }),
    compactions: call.compactions,
    transcript: call.transcript,
    ...(call.leftovers === undefined ? {} : { leftovers: call.leftovers }),
    ...(call.session === undefined ? {} : { session: call.session }),
  };
}

/** What a call came to, with the structured result read from its reply. */
function outcomeOf<R>(
  end: CallEnd,
  tag: string,
  schema: ZodType<R>,
): AgentCallOutcome<R> {
  if (end.kind !== "ran") return end;
  const { run } = end;
  const commits = run.commits.length;

  const parsed = parseTagged(run.stdout, tag, schema);
  switch (parsed.kind) {
    case "ok":
      return { kind: "returned", result: parsed.value, commits };
    case "missing":
      return {
        kind: "no-result",
        problem: { kind: "missing" },
        commits,
        session: sessionOf(run),
      };
    case "invalid-json":
    case "fails-schema":
      return {
        kind: "no-result",
        problem: {
          kind: parsed.kind,
          detail: parsed.detail,
          block: parsed.block,
        },
        commits,
        session: sessionOf(run),
      };
    default:
      throw new Error(
        `A tagged result of an unknown kind: ${JSON.stringify(parsed satisfies never)}`,
      );
  }
}

/**
 * The session an agent call reported in its `init` line. Claude Code always
 * prints one, so a call without one means the sandbox is broken.
 */
function sessionOf(run: SandboxRunResult): string {
  const session = run.iterations.at(-1)?.sessionId;
  if (session === undefined || session === "") {
    throw new Error("An agent call in drain's sandbox reported no session.");
  }
  return session;
}

/**
 * Runs one agent call in the story's sandbox, and checks that the story
 * branch on the host then holds what the sandbox holds (ADR 0003). It times
 * the call by the runner's clock, which it reads right before and right
 * after the call, and gives back what the call's stream showed.
 *
 * A call that sandcastle says failed ended early when its `result` event's
 * `terminal_reason` says so (ADR 0004). An exit 1 after `completed`, a call
 * with no `result` event and a call that went silent stay failed.
 *
 * 1. The call's stream goes in the story run's logs as its transcript,
 *    `<n>-<step>.transcript.jsonl`, and what the agent left uncommitted as
 *    `<n>-<step>.uncommitted.patch`.
 * 2. sandcastle brings commits back only after a call succeeds, so after a
 *    call that fails or ends early, a run that does nothing brings them back.
 * 3. The tree of the story branch on the host must match the tree at `HEAD`
 *    in the sandbox. sandcastle's sync can fail without an error.
 * 4. If the host is out of step, the sandbox's commits since it opened go in
 *    the logs as `<n>-<step>.sandbox-commits.patch`, and the reason names
 *    that file. Out of step wins over the call's own outcome.
 */
async function runCall(
  open: OpenSandbox,
  {
    agent,
    prompt,
    step,
  }: {
    readonly agent: AgentProvider;
    readonly prompt: string;
    readonly step: Step;
  },
): Promise<{
  readonly end: CallEnd;
  /** When the call started, in ISO 8601 UTC. */
  readonly startedAt: string;
  readonly durationMs: number;
  /** The call's last `result` event, if it printed one. */
  readonly result?: ResultEvent;
  /** The call's session, if its stream showed one. */
  readonly session?: string;
  readonly compactions: number;
  /** The call's transcript, as a POSIX path from the drain's folder. */
  readonly transcript: string;
  /**
   * The patch of what the call left uncommitted, as a POSIX path from the
   * drain's folder, if it left anything.
   */
  readonly leftovers?: string;
}> {
  open.runs += 1;
  const call = `${open.runs}-${step}`;
  const stream = watchingStream(agent);
  const wrapped = asAgentCall(withCleanTree(stream.agent));
  let end: CallEnd;
  const started = open.now();
  try {
    end = {
      kind: "ran",
      run: await open.sandbox.run({ agent: wrapped, prompt, name: step }),
    };
  } catch (error) {
    if (isTagged(error, ["AgentError"])) {
      end = earlyEnd(stream.watched().result) ?? {
        kind: "failed",
        reason: oneLine(error.message),
      };
    } else if (isTagged(error, ["AgentIdleTimeoutError"])) {
      end = { kind: "failed", reason: oneLine(error.message) };
    } else if (isTagged(error, SYNC_ERRORS)) {
      end = { kind: "out-of-step", reason: syncFailure(error) };
    } else {
      throw error;
    }
  }
  const ended = open.now();
  const { result, session, compactions, lines } = stream.watched();
  const transcript = `${call}.transcript.jsonl`;
  await mkdir(open.logs, { recursive: true });
  await writeFile(
    path.join(open.logs, transcript),
    lines.map((line) => `${line}\n`).join(""),
  );
  const after = await afterCall(open, call, end);
  return {
    end: after.end,
    startedAt: started.toISOString(),
    durationMs: ended.getTime() - started.getTime(),
    ...(result === undefined ? {} : { result }),
    ...(session === undefined ? {} : { session }),
    compactions,
    transcript: `${open.story}/${transcript}`,
    ...(after.leftovers === undefined
      ? {}
      : { leftovers: `${open.story}/${after.leftovers}` }),
  };
}

/**
 * Steps 1 to 4 of `runCall`, after the call itself: saves what it left
 * uncommitted, brings back a failed call's commits, and checks the host is
 * in step. It gives back what the call came to, and the name of the patch of
 * what the call left uncommitted, if it left anything. The bring-back run's
 * patch isn't the call's.
 */
async function afterCall(
  open: OpenSandbox,
  call: string,
  end: CallEnd,
): Promise<{ readonly end: CallEnd; readonly leftovers?: string }> {
  let outcome = end;
  // Right away, before a later run can overwrite the patch.
  const leftovers = await collectLeftovers(open, `${call}.uncommitted.patch`);
  const left = leftovers === undefined ? {} : { leftovers };
  if (outcome.kind === "failed" || outcome.kind === "ended-early") {
    const failure = await bringBack(open);
    // Files changed after the failed call's own clean-up, such as by a
    // process it left running, are saved apart.
    await collectLeftovers(open, `${call}.bring-back.uncommitted.patch`);
    if (failure !== undefined) {
      outcome = { kind: "out-of-step", reason: failure };
    }
  }
  if (outcome.kind !== "out-of-step") {
    const difference = await treeCheck(open);
    if (difference !== undefined) {
      outcome = { kind: "out-of-step", reason: difference };
    }
  }
  if (outcome.kind === "out-of-step") {
    const saved = await saveSandboxCommits(
      open,
      `${call}.sandbox-commits.patch`,
    );
    return {
      end: { kind: "out-of-step", reason: `${outcome.reason}. ${saved}` },
      ...left,
    };
  }
  return { end: outcome, ...left };
}

/**
 * An early end (GLOSSARY.md), if a failed call's `result` event names a
 * `terminal_reason` other than `completed`. sandcastle's own error then holds
 * only stream lines (ADR 0004), so the event's text is the detail.
 */
function earlyEnd(event: ResultEvent | undefined): CallEnd | undefined {
  const terminalReason = event?.terminalReason;
  if (terminalReason === undefined || terminalReason === "completed") {
    return undefined;
  }
  const detail = oneLine(event?.text ?? "");
  return {
    kind: "ended-early",
    terminalReason,
    ...(detail === "" ? {} : { detail }),
  };
}

/**
 * Brings a failed call's commits back with a run that does nothing, and
 * returns why the host is out of step if that run fails.
 */
async function bringBack(open: OpenSandbox): Promise<string | undefined> {
  try {
    await open.sandbox.run({
      agent: withCleanTree(BRING_BACK_AGENT),
      prompt: "",
      name: "bring-back",
    });
    return undefined;
  } catch (error) {
    if (isTagged(error, SYNC_ERRORS)) return syncFailure(error);
    // Its clean-up failed, so sandcastle didn't sync.
    if (isTagged(error, ["AgentError"])) {
      return `the run that brings commits back failed: ${oneLine(error.message)}`;
    }
    throw error;
  }
}

/** A failed sync of sandcastle's, by its error's first line. */
function syncFailure(error: Error): string {
  return `sandcastle's sync failed: ${oneLine(error.message.split("\n", 1)[0] ?? "")}`;
}

/**
 * The tree check (ADR 0003): how the story branch on the host differs from
 * `HEAD` in the sandbox, if their trees differ or the branch is gone.
 */
async function treeCheck(open: OpenSandbox): Promise<string | undefined> {
  const host = await hostTree(open.root, open.branch);
  if (host === undefined) return "the story branch is gone from the host";
  const sandbox = await mustExec(
    open.sandbox,
    "git rev-parse --verify 'HEAD^{tree}'",
    "read the tree at HEAD",
  );
  const sandboxTree = sandbox.trim();
  if (host === sandboxTree) return undefined;
  return `the story branch's tree is ${host.slice(0, SHORT_ID)} on the host and ${sandboxTree.slice(0, SHORT_ID)} in the sandbox`;
}

/** The tree of a branch on the host, or undefined if there's no such branch. */
async function hostTree(
  root: string,
  branch: string,
): Promise<string | undefined> {
  try {
    const { stdout } = await promisify(execFile)(
      "git",
      ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}^{tree}`],
      { cwd: root },
    );
    return stdout.trim();
  } catch (error) {
    // --verify --quiet exits 1, and says nothing, for a ref that's missing.
    if (error instanceof Error && "code" in error && error.code === 1) {
      return undefined;
    }
    throw error;
  }
}

/**
 * Saves the sandbox's commits since it opened, as a `git format-patch`
 * series in this file in the story run's logs. Returns a sentence that names
 * the file relative to the target repo, or says there were no commits.
 */
async function saveSandboxCommits(
  open: OpenSandbox,
  file: string,
): Promise<string> {
  const series = Buffer.from(
    await mustExec(
      open.sandbox,
      saveCommitsCommand(open.openingHead),
      "save the commits",
    ),
    "base64",
  );
  if (series.length === 0) return "The sandbox made no commits since it opened";
  await mkdir(open.logs, { recursive: true });
  const saved = path.join(open.logs, file);
  await writeFile(saved, series);
  return `The sandbox's commits since it opened are in ${path.relative(open.root, saved)}`;
}

/**
 * Prints the sandbox's commits since `from`, as a `git format-patch` series,
 * in base64. The series goes to a file in the git dir first, since a pipe
 * would hide format-patch's exit status.
 */
function saveCommitsCommand(from: string): string {
  return `drain_git_dir="$(git rev-parse --absolute-git-dir)" || exit 1
drain_series="$drain_git_dir/drain-sandbox-commits.patch"
if ! git format-patch --stdout ${from}..HEAD > "$drain_series"; then rm -f "$drain_series"; exit 1; fi
base64 < "$drain_series"
drain_status=$?
rm -f "$drain_series"
exit "$drain_status"`;
}

/** The commit at `HEAD` in a sandbox that just opened. */
async function headOf(sandbox: Sandbox): Promise<string> {
  const head = (
    await mustExec(sandbox, "git rev-parse HEAD", "read HEAD")
  ).trim();
  if (!/^[0-9a-f]{40,64}$/u.test(head)) {
    throw new Error(
      `drain read a HEAD that's no commit id in its sandbox: ${head}`,
    );
  }
  return head;
}

/**
 * A sandbox command's output. Throws if the command fails, since the sandbox
 * is then broken.
 */
async function mustExec(
  sandbox: Sandbox,
  command: string,
  purpose: string,
): Promise<string> {
  const { stdout, stderr, exitCode } = await sandbox.exec(command);
  if (exitCode !== 0) {
    throw new Error(
      `drain couldn't ${purpose} in its sandbox: ${oneLine(stderr)}`,
    );
  }
  return stdout;
}

/**
 * Moves the patch that drain's clean-tree wrapper saved in the sandbox to
 * this file in the story run's logs, if the agent left anything uncommitted,
 * and gives back the file's name then. Throws if the sandbox can't hand it
 * over.
 */
async function collectLeftovers(
  open: OpenSandbox,
  file: string,
): Promise<string | undefined> {
  const patch = Buffer.from(
    await mustExec(
      open.sandbox,
      COLLECT_LEFTOVERS,
      "collect what an agent left uncommitted",
    ),
    "base64",
  );
  if (patch.length === 0) return undefined;
  await mkdir(open.logs, { recursive: true });
  await writeFile(path.join(open.logs, file), patch);
  return file;
}

/**
 * Whether an error is one of these of sandcastle's. sandcastle doesn't export
 * its error classes, and each of its errors names its class in `_tag`.
 */
function isTagged(error: unknown, tags: readonly string[]): error is Error {
  if (!(error instanceof Error)) return false;
  const tag: unknown = Reflect.get(error, "_tag");
  return typeof tag === "string" && tags.includes(tag);
}

/** A message on one line, cut short if it's long. */
function oneLine(message: string): string {
  const line = message.replaceAll(/\s+/g, " ").trim();
  return line.length <= REASON_LENGTH
    ? line
    : `${line.slice(0, REASON_LENGTH - 1)}…`;
}
