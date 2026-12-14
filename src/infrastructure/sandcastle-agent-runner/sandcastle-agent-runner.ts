import { execFile } from "node:child_process";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  claudeCode,
  createSandbox,
  type AgentProvider,
  type Sandbox,
  type SandboxRunResult,
} from "@ai-hero/sandcastle";
import type { AgentRunner } from "../../application/contracts/agent-runner/agent-runner.ts";
import type { ImplementerInput } from "../../application/contracts/agent-runner/types/implementer-input.ts";
import type { SandboxOpening } from "../../application/contracts/agent-runner/types/sandbox-opening.ts";
import type { AgentCallOutcome } from "../../domain/agent-call-outcome/agent-call-outcome.ts";
import type { Step } from "../../domain/drain-event/types/step.ts";
import type { ImplementerResult } from "../../domain/implementer-result/implementer-result.ts";
import { BRING_BACK_AGENT } from "./constants/bring-back-agent.ts";
import { IMPLEMENTER_RESULT_SCHEMA } from "./constants/implementer-result-schema.ts";
import { LEFTOVERS_FILE } from "./constants/leftovers-file.ts";
import { RUNS_FOLDER } from "./constants/runs-folder.ts";
import type { SandboxProviderFactory } from "./types/sandbox-provider-factory.ts";
import { implementerPrompt } from "./utils/implementer-prompt.ts";
import { asAgentCall } from "./utils/as-agent-call.ts";
import { parseTagged } from "./utils/parse-tagged.ts";
import { withCleanTree } from "./utils/with-clean-tree.ts";

// Story 08 makes each step's model a setting.
const IMPLEMENTER_MODEL = "claude-opus-5-5";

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

/** A story's open sandbox, and what the runner keeps about it. */
type OpenSandbox = {
  readonly sandbox: Sandbox;
  /** The story run's logs folder. */
  readonly logs: string;
  /** How many agent calls the sandbox has run so far. */
  calls: number;
};

/** What an agent call came to, before drain reads its result. */
type AgentCall =
  | { readonly kind: "ran"; readonly run: SandboxRunResult }
  | { readonly kind: "failed"; readonly reason: string }
  | { readonly kind: "out-of-step"; readonly reason: string };

/**
 * Runs a story's agents through sandcastle (ADR 0001), each story in a
 * sandbox of its own, which sandcastle opens on a host worktree of the story
 * branch in the target repo's `.sandcastle/worktrees/`.
 */
export class SandcastleAgentRunner implements AgentRunner {
  readonly #root: string;
  readonly #sandboxProvider: SandboxProviderFactory;
  readonly #logs: string;
  #excluded: Promise<void> | undefined;

  constructor({
    root,
    sandboxProvider,
    logs,
  }: {
    readonly root: string;
    readonly sandboxProvider: SandboxProviderFactory;
    /**
     * The drain's logs folder, which holds a folder for each story run's
     * logs. It's made when a log is first written.
     */
    readonly logs: string;
  }) {
    this.#root = root;
    this.#sandboxProvider = sandboxProvider;
    this.#logs = logs;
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
    const open: OpenSandbox = {
      sandbox,
      logs: path.join(this.#logs, story.id),
      calls: 0,
    };
    return {
      kind: "opened",
      sandbox: {
        runImplementer: (input) => runImplementer(open, input),
        close: async () => {
          await sandbox.close();
        },
      },
    };
  };
}

/**
 * Adds each folder to the target repo's info/exclude, unless it's there
 * (ADR 0003), so the repo's status stays clean. sandcastle keeps its
 * worktrees, logs and patches in `.sandcastle/`, and keeps a worktree whose
 * status isn't clean when it closes. drain keeps its logs in its runs folder.
 */
async function excludeFolders(
  root: string,
  folders: readonly string[],
): Promise<void> {
  const { stdout } = await promisify(execFile)(
    "git",
    ["rev-parse", "--git-path", "info/exclude"],
    { cwd: root },
  );
  const file = path.resolve(root, stdout.trim());
  await mkdir(path.dirname(file), { recursive: true });
  const text = await readFile(file, "utf8").catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return "";
    }
    throw error;
  });
  const lines = new Set(text.split("\n").map((line) => line.trim()));
  const missing = folders.filter((folder) => !lines.has(folder));
  if (missing.length === 0) return;
  const newline = text === "" || text.endsWith("\n") ? "" : "\n";
  await appendFile(
    file,
    `${newline}${missing.map((folder) => `${folder}\n`).join("")}`,
  );
}

async function runImplementer(
  open: OpenSandbox,
  input: ImplementerInput,
): Promise<AgentCallOutcome<ImplementerResult>> {
  // An inline prompt reaches the agent as it is. A prompt file would have
  // sandcastle fill {{KEY}}s and run !`commands` in the story's text.
  const prompt = await implementerPrompt(input);
  const call = await agentCall(open, {
    agent: asAgentCall(withCleanTree(claudeCode(IMPLEMENTER_MODEL))),
    prompt,
    step: "implementer",
  });
  if (call.kind !== "ran") return call;
  const { run } = call;

  const parsed = parseTagged(
    run.stdout,
    "implementer-result",
    IMPLEMENTER_RESULT_SCHEMA,
  );
  switch (parsed.kind) {
    case "ok":
      return {
        kind: "returned",
        result: parsed.value,
        commits: run.commits.length,
      };
    case "missing":
      return { kind: "no-result", problem: { kind: "missing" } };
    case "invalid-json":
    case "fails-schema":
      return {
        kind: "no-result",
        problem: { kind: parsed.kind, detail: parsed.detail },
      };
    default:
      throw new Error(
        `A tagged result of an unknown kind: ${JSON.stringify(parsed satisfies never)}`,
      );
  }
}

/**
 * Runs one agent call in the story's sandbox, and saves what the agent left
 * uncommitted in the story run's logs, as `<n>-<step>.uncommitted.patch`.
 * The agent must be wrapped in `withCleanTree`.
 *
 * sandcastle brings commits back only after a call succeeds, so after a call
 * that fails, a run that does nothing brings them back.
 */
async function agentCall(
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
): Promise<AgentCall> {
  open.calls += 1;
  const call = `${open.calls}-${step}`;
  let outcome: AgentCall;
  try {
    outcome = {
      kind: "ran",
      run: await open.sandbox.run({ agent, prompt, name: step }),
    };
  } catch (error) {
    if (!isTagged(error, ["AgentError", "AgentIdleTimeoutError"])) throw error;
    outcome = { kind: "failed", reason: oneLine(error.message) };
  }
  // Right away, before a later run can overwrite the patch.
  await collectLeftovers(open, `${call}.uncommitted.patch`);
  if (outcome.kind === "failed") {
    await open.sandbox.run({
      agent: withCleanTree(BRING_BACK_AGENT),
      prompt: "",
      name: "bring-back",
    });
    // Files changed after the failed call's own clean-up, such as by a
    // process it left running, are saved apart.
    await collectLeftovers(open, `${call}.bring-back.uncommitted.patch`);
  }
  return outcome;
}

/**
 * Moves the patch that drain's clean-tree wrapper saved in the sandbox to
 * this file in the story run's logs, if the agent left anything uncommitted.
 * Throws if the sandbox can't hand it over.
 */
async function collectLeftovers(
  open: OpenSandbox,
  file: string,
): Promise<void> {
  const { stdout, stderr, exitCode } =
    await open.sandbox.exec(COLLECT_LEFTOVERS);
  if (exitCode !== 0) {
    throw new Error(
      `drain couldn't collect what an agent left uncommitted in its sandbox: ${oneLine(stderr)}`,
    );
  }
  const patch = Buffer.from(stdout, "base64");
  if (patch.length === 0) return;
  await mkdir(open.logs, { recursive: true });
  await writeFile(path.join(open.logs, file), patch);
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
