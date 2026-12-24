import path from "node:path";
import { createSandbox, type Sandbox } from "@ai-hero/sandcastle";
import type { AgentRunner } from "../../application/contracts/agent-runner/agent-runner.ts";
import type { SandboxOpening } from "../../application/contracts/agent-runner/types/sandbox-opening.ts";
import { RUNS_FOLDER } from "../constants/runs-folder.ts";
import { fixerCall } from "../fixer-call/fixer-call.ts";
import { fixerRetry } from "../fixer-call/fixer-retry.ts";
import { resumedFixerCall } from "../fixer-call/resumed-fixer-call.ts";
import { implementerCall } from "../implementer-call/implementer-call.ts";
import { implementerRetry } from "../implementer-call/implementer-retry.ts";
import { polisherCall } from "../polisher-call/polisher-call.ts";
import { polisherRetry } from "../polisher-call/polisher-retry.ts";
import { SandcastleCheckRunner } from "../sandcastle-check-runner/sandcastle-check-runner.ts";
import { excludeFolders } from "../utils/exclude-folders.ts";
import type { OpenSandbox } from "./types/open-sandbox.ts";
import type { SandboxProviderFactory } from "./types/sandbox-provider-factory.ts";
import { addLensCopies } from "./utils/add-lens-copies.ts";
import { headOf } from "./utils/head-of.ts";
import { isTagged } from "./utils/is-tagged.ts";
import { runPlainCall } from "./utils/run-plain-call.ts";
import { runStructuredCall } from "./utils/run-structured-call.ts";

/**
 * The folders in the target repo that drain's sandboxes write to, as
 * info/exclude names them: sandcastle's, and drain's logs.
 */
const EXCLUDED_FOLDERS = [".sandcastle/", `${RUNS_FOLDER}/`];

/**
 * Runs a story's agents through sandcastle (ADR 0001), each story in a
 * sandbox of its own, which sandcastle opens on a host worktree of the story
 * branch in the target repo's `.sandcastle/worktrees/`. The feature review's
 * sandbox opens on its own branch in the same way: nothing here depends on
 * whose sandbox it is but the prompts, which follow what each agent is told.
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
     * The drain's folder, which holds a folder for each sandbox's
     * transcripts and patches, named for its id. It's made when one is first
     * written.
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
        runImplementer: async (input, settings) =>
          runStructuredCall(open, settings, await implementerCall(input)),
        retryImplementer: async (retry, settings) =>
          runStructuredCall(open, settings, implementerRetry(retry)),
        addLensCopies: (lenses) => addLensCopies(open, lenses),
        runFixer: async (input, settings) =>
          runPlainCall(open, settings, await fixerCall(input)),
        resumeFixer: async (resume, settings) =>
          runPlainCall(open, settings, await resumedFixerCall(resume)),
        retryFixer: async (retry, settings) =>
          runPlainCall(open, settings, fixerRetry(retry)),
        runPolisher: async (input, settings) =>
          runStructuredCall(open, settings, await polisherCall(input)),
        retryPolisher: async (findings, retry, settings) =>
          runStructuredCall(open, settings, polisherRetry(findings, retry)),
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
