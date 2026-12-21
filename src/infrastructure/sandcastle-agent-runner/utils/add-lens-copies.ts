import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type * as z from "zod";
import type { LensCopiesAddition } from "../../../application/contracts/agent-runner/types/lens-copies-addition.ts";
import type { LensInput } from "../../../application/contracts/agent-runner/types/lens-input.ts";
import type { AgentCall } from "../../../domain/agents/agent-call/agent-call.ts";
import type { LensResult } from "../../../domain/agents/lens-result/lens-result.ts";
import type { Lens } from "../../../domain/agents/lens/lens.ts";
import type { StepSettings } from "../../../domain/agents/step-settings/step-settings.ts";
import type { LENS_RESULT_SCHEMA } from "../../lens-call/constants/lens-result-schema.ts";
import { lensCall } from "../../lens-call/lens-call.ts";
import { lensResultFrom } from "../../lens-call/lens-result-from.ts";
import { lensRetry } from "../../lens-call/lens-retry.ts";
import type { StructuredPrompt } from "../../types/structured-prompt.ts";
import { singleQuoted } from "../../utils/single-quoted.ts";
import { LEFTOVERS_FILE } from "../constants/leftovers-file.ts";
import type { CallEnd } from "../types/call-end.ts";
import type { OpenSandbox } from "../types/open-sandbox.ts";
import { agentFor } from "./agent-for.ts";
import { asAgentCall } from "./as-agent-call.ts";
import { headOf } from "./head-of.ts";
import { inLensCopy } from "./in-lens-copy.ts";
import { mustExec } from "./must-exec.ts";
import { oneLine } from "./one-line.ts";
import { outcomeOf } from "./outcome-of.ts";
import { runAgent } from "./run-agent.ts";
import { saveSandboxCommits } from "./save-sandbox-commits.ts";
import { treeCheck } from "./tree-check.ts";
import { withFigures } from "./with-figures.ts";

/** How many of the paths that a lens left in the sandbox's clone a reason names. */
const PATHS_NAMED = 3;

/** A review round's lens copies, as the runner keeps them. */
type OpenCopies = {
  /** The commit in the sandbox that each copy was cut from. */
  readonly base: string;
  /** Each lens's copy, a folder in the sandbox, by the lens. */
  readonly copies: ReadonlyMap<Lens, string>;
};

/**
 * Adds a lens copy for each lens, one at a time: a detached worktree of the
 * story's clone at its `HEAD`, in `lenses/<lens>` beside the clone (ADR
 * 0004). If one can't be added, it removes those it added, and gives git's
 * first line of why.
 */
export async function addLensCopies(
  open: OpenSandbox,
  lenses: readonly Lens[],
): Promise<LensCopiesAddition> {
  const base = await headOf(open.sandbox);
  const clone = (
    await mustExec(
      open.sandbox,
      "git rev-parse --show-toplevel",
      "find the story's clone",
    )
  ).trim();
  const folder = `${path.posix.dirname(clone)}/lenses`;
  const copies = new Map<Lens, string>();
  for (const lens of lenses) {
    const copy = `${folder}/${lens}`;
    const { exitCode, stderr } = await open.sandbox.exec(
      `git worktree add -q --detach ${singleQuoted(copy)} ${base}`,
    );
    if (exitCode !== 0) {
      await removeLensCopies(open, copies);
      const [why = ""] = stderr.trim().split("\n", 1);
      return {
        kind: "failed",
        reason:
          why === ""
            ? `git worktree add exited with code ${exitCode}`
            : oneLine(why),
      };
    }
    copies.set(lens, copy);
  }
  const added: OpenCopies = { base, copies };
  return {
    kind: "added",
    copies: {
      sandboxHead: base,
      runLens: async (lens, input, settings) =>
        runLensCall(open, added, lens, input, settings, async () =>
          lensCall(lens, input),
        ),
      retryLens: async (lens, input, retry, settings) =>
        runLensCall(open, added, lens, input, settings, async () =>
          lensRetry(lens, input, retry),
        ),
      remove: () => removeLensCopies(open, copies),
    },
  };
}

/**
 * Removes each lens copy, then prunes the worktrees git still lists. Throws
 * if one can't be removed, since the sandbox is then broken.
 */
async function removeLensCopies(
  open: OpenSandbox,
  copies: ReadonlyMap<Lens, string>,
): Promise<void> {
  for (const copy of copies.values()) {
    await mustExec(
      open.sandbox,
      `git worktree remove --force ${singleQuoted(copy)}`,
      "remove a lens copy",
    );
  }
  await mustExec(open.sandbox, "git worktree prune", "prune the lens copies");
}

/**
 * Runs a lens's agent call in its copy, with its step's settings, and reads
 * its structured result (ADR 0005) against what the lens was told: its
 * `previous` must answer each of its earlier findings once, and its findings
 * are numbered on from its first number in the round. It claims its number
 * in the sandbox's sequence before anything else, even its prompt, so lenses
 * started together are numbered in the order they started.
 *
 * Lenses get no bring-back run, since none of their commits may reach the
 * story. Instead, after each call, `afterLensCall` saves what the lens left
 * in its copy and checks the story.
 */
async function runLensCall(
  open: OpenSandbox,
  { base, copies }: OpenCopies,
  lens: Lens,
  input: LensInput,
  settings: StepSettings,
  prompted: () => Promise<
    StructuredPrompt<z.output<typeof LENS_RESULT_SCHEMA>>
  >,
): Promise<AgentCall<LensResult>> {
  const copy = copies.get(lens);
  if (copy === undefined) {
    throw new Error(`drain added no lens copy for the ${lens} lens.`);
  }
  open.runs += 1;
  const call = `${open.runs}-${lens}`;
  const { prompt, tag, schema, extraArgs } = await prompted();
  const ran = await runAgent(open, {
    call,
    agent: agentFor(settings, extraArgs),
    wrap: (watched) => asAgentCall(inLensCopy(copy, watched)),
    prompt,
    name: lens,
    after: (end) => afterLensCall(open, { call, copy, base }, end),
  });
  return withFigures(open, ran, (end) => {
    const outcome = outcomeOf(end, tag, schema);
    return outcome.kind === "returned"
      ? {
          ...outcome,
          result: lensResultFrom(lens, outcome.result, copy, {
            from: input.numberFrom,
          }),
        }
      : outcome;
  });
}

/**
 * After a lens's call: saves what it left in its copy as
 * `<call>.leftovers.patch`, which resets the copy, then runs the story checks
 * (ADR 0004). A copy whose leftovers can't be saved makes the call `failed`.
 * A story check that fails makes it `out-of-step`, and saves the sandbox's
 * commits, as after any other call.
 */
async function afterLensCall(
  open: OpenSandbox,
  inCopy: {
    readonly call: string;
    readonly copy: string;
    readonly base: string;
  },
  end: CallEnd,
): Promise<{ readonly end: CallEnd; readonly leftovers?: string }> {
  let outcome = end;
  const collected = await collectLensLeftovers(open, inCopy);
  const left =
    collected.kind === "collected" && collected.file !== undefined
      ? { leftovers: collected.file }
      : {};
  if (collected.kind === "failed" && outcome.kind !== "out-of-step") {
    outcome = { kind: "failed", reason: collected.reason };
  }
  if (outcome.kind !== "out-of-step") {
    const broken = await storyCheck(open, end);
    if (broken !== undefined) outcome = { kind: "out-of-step", reason: broken };
  }
  if (outcome.kind === "out-of-step") {
    const saved = await saveSandboxCommits(open, inCopy.call);
    return {
      end: { kind: "out-of-step", reason: `${outcome.reason}. ${saved}` },
      ...left,
    };
  }
  return { end: outcome, ...left };
}

/**
 * Saves what a lens left in its copy, committed or not, as one binary patch
 * from the copy's base, in `<call>.leftovers.patch` in the story run's logs,
 * then resets the copy to its base. A separate command does it after the
 * call, since one the call kills could skip what follows it.
 */
async function collectLensLeftovers(
  open: OpenSandbox,
  {
    call,
    copy,
    base,
  }: { readonly call: string; readonly copy: string; readonly base: string },
): Promise<
  | { readonly kind: "collected"; readonly file?: string }
  | { readonly kind: "failed"; readonly reason: string }
> {
  const { stdout, stderr, exitCode } = await open.sandbox.exec(
    lensLeftoversCommand(base),
    { cwd: copy },
  );
  if (exitCode !== 0) {
    return {
      kind: "failed",
      reason: `drain couldn't save what the lens left in its copy: ${oneLine(stderr)}`,
    };
  }
  const patch = Buffer.from(stdout, "base64");
  if (patch.length === 0) return { kind: "collected" };
  const file = `${call}.leftovers.patch`;
  await mkdir(open.logs, { recursive: true });
  await writeFile(path.join(open.logs, file), patch);
  return { kind: "collected", file };
}

/**
 * Prints, in base64, a binary patch of all a lens copy holds that its base
 * doesn't, commits and uncommitted files alike, and resets the copy to its
 * base. It prints nothing for a copy at its base with nothing changed. The
 * patch goes through the copy's own git dir, so lenses never share it.
 */
function lensLeftoversCommand(base: string): string {
  return `drain_head="$(git rev-parse HEAD)" || exit 1
drain_changes="$(git status --porcelain)" || exit 1
if [ "$drain_head" = "${base}" ] && [ -z "$drain_changes" ]; then exit 0; fi
drain_patch="$(git rev-parse --absolute-git-dir)/${LEFTOVERS_FILE}" || exit 1
git add -A &&
  git diff --cached --binary ${base} > "$drain_patch" &&
  git reset -q --hard ${base} &&
  git clean -fdq || exit 1
base64 < "$drain_patch"
drain_status=$?
rm -f "$drain_patch"
exit "$drain_status"`;
}

/**
 * The story checks after a lens's call (ADR 0004), which say why the story
 * is out of step, if it is: sandcastle brought none of the call's commits to
 * the story branch, the tree check passes, and the story's clone is clean.
 */
async function storyCheck(
  open: OpenSandbox,
  end: CallEnd,
): Promise<string | undefined> {
  const commits = end.kind === "ran" ? end.run.commits.length : 0;
  if (commits > 0) {
    return `sandcastle brought ${commits === 1 ? "a commit" : `${commits} commits`} from its run to the sandbox's branch`;
  }
  const difference = await treeCheck(open);
  if (difference !== undefined) return difference;
  const status = await mustExec(
    open.sandbox,
    "git --no-optional-locks status --porcelain",
    "read the status of the story's clone",
  );
  const paths = status
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => line.slice(3));
  if (paths.length === 0) return undefined;
  const named = paths.slice(0, PATHS_NAMED).join(", ");
  const more =
    paths.length > PATHS_NAMED ? ` and ${paths.length - PATHS_NAMED} more` : "";
  return `it changed the sandbox's clone: ${named}${more}`;
}
