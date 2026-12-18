// The stub `claude` (docs/features/walking-skeleton/01-stub-claude.md). The
// shim in the stub's bin folder runs it as `node cli.ts <stub folder> <args>`.
// It answers an agent call from the script in the stub's folder, as Claude
// Code would: stream-json events on stdout, and commits in its working folder.
// It uses Node's built-ins only, so it can run anywhere Node does.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { link, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Flags } from "./types/flags.ts";
import type { Invocation } from "./types/invocation.ts";
import type { Script } from "./types/script.ts";
import type { ScriptedCall } from "./types/scripted-call.ts";
import type { ScriptedCommit } from "./types/scripted-commit.ts";
import { invocationFile } from "./utils/invocation-file.ts";
import { parseFlags } from "./utils/parse-flags.ts";
import { parseInvocation } from "./utils/parse-invocation.ts";
import { streamEvents } from "./utils/stream-events.ts";

const [stubDir = "", ...args] = process.argv.slice(2);
const log = path.join(stubDir, "invocations");

// It sets the exit code rather than calling process.exit(), which could cut
// off stdout on a pipe.
process.exitCode = await answer();

async function answer(): Promise<number> {
  // sandcastle writes the prompt to stdin and doesn't handle EPIPE, so the
  // stub reads it to the end before anything else.
  const prompt = await readStdin();
  const number = await record({
    args,
    prompt,
    cwd: process.cwd(),
    env: environment(),
  });
  const parsed = parseFlags(args);
  if (parsed.kind === "wrong") return fail(parsed.reason);
  const { flags } = parsed;
  const script = parseScript(
    await readFile(path.join(stubDir, "script.json"), "utf8"),
  );

  const answering = answeringCalls(
    script,
    prompt,
    await earlierPrompts(number),
  );
  const [call] = answering;
  if (call === undefined) {
    return fail(
      `no scripted call answers this prompt:\n${prompt.slice(0, 2000)}`,
    );
  }
  if (answering.length > 1) {
    const texts = answering.map((each) => JSON.stringify(each.promptContains));
    return fail(
      `${answering.length} scripted calls answer this prompt, for ${texts.join(", ")}. Their texts must differ.`,
    );
  }

  for (const commit of call.commits ?? []) await makeCommit(commit);
  await writeFiles(call.uncommitted ?? {});
  for (const gitArgs of call.git ?? []) git([...gitArgs]);

  const events = streamEvents(call, {
    sessionId: sessionOf(call, flags),
    model: flags.values.get("--model") ?? "",
    cwd: process.cwd(),
  });
  process.stdout.write(
    events.map((event) => `${JSON.stringify(event)}\n`).join(""),
  );
  return (
    call.exitCode ??
    (call.failsToStart === true ||
    call.cutOff === true ||
    call.result?.is_error === true
      ? 1
      : 0)
  );
}

/** The scripted calls whose texts the prompt contains, as often as they expect. */
function answeringCalls(
  script: Script,
  prompt: string,
  earlier: readonly string[],
): ScriptedCall[] {
  return script.calls.filter(
    (call) =>
      holdsAll(prompt, call) &&
      earlier.filter((each) => holdsAll(each, call)).length ===
        (call.matchesBefore ?? 0),
  );
}

/** Whether a prompt contains every one of a scripted call's texts. */
function holdsAll(prompt: string, { promptContains }: ScriptedCall): boolean {
  const texts =
    typeof promptContains === "string" ? [promptContains] : promptContains;
  return texts.every((text) => prompt.includes(text));
}

/** The prompts of the invocations numbered before this one. */
async function earlierPrompts(number: number): Promise<string[]> {
  const prompts: string[] = [];
  for (let earlier = 0; earlier < number; earlier += 1) {
    const text = await readFile(
      path.join(log, invocationFile(earlier)),
      "utf8",
    );
    prompts.push(parseInvocation(text).prompt);
  }
  return prompts;
}

function fail(reason: string): number {
  process.stderr.write(`stub claude: ${reason}\n`);
  return 1;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Adds the invocation to the stub's log under the next free number, and
 * returns that number. The link either claims a number or fails, and the
 * record is whole when it appears. So the log has no gaps, and concurrent
 * calls get numbers in the order they claim them.
 */
async function record(invocation: Invocation): Promise<number> {
  await mkdir(log, { recursive: true });
  const draft = path.join(log, `.${randomUUID()}.json`);
  await writeFile(draft, JSON.stringify(invocation));
  try {
    for (let number = 0; ; number += 1) {
      try {
        await link(draft, path.join(log, invocationFile(number)));
        return number;
      } catch (error) {
        if (!isAlreadyTaken(error)) throw error;
      }
    }
  } finally {
    await rm(draft);
  }
}

// A function declaration, because answer() runs before the module's consts
// below it are set.
function isAlreadyTaken(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "EEXIST";
}

function environment(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, value]],
    ),
  );
}

/**
 * The session the call reports. A resumed session goes on unless the call
 * forks it, and a new or forked one takes the scripted id or a fresh one.
 */
function sessionOf(call: ScriptedCall, flags: Flags): string {
  const resumed = flags.values.get("--resume");
  if (resumed !== undefined && !flags.switches.has("--fork-session")) {
    return resumed;
  }
  return call.sessionId ?? randomUUID();
}

async function makeCommit(commit: ScriptedCommit): Promise<void> {
  await writeFiles(commit.files);
  git(["add", "--", ...Object.keys(commit.files)]);
  git(["commit", "--quiet", "--file=-"], commit.message);
}

/** Writes each file byte for byte, so line endings stay as scripted. */
async function writeFiles(
  files: Readonly<Record<string, string | { readonly base64: string }>>,
): Promise<void> {
  for (const [file, content] of Object.entries(files)) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(
      file,
      typeof content === "string"
        ? content
        : Buffer.from(content.base64, "base64"),
    );
  }
}

function git(gitArgs: string[], input?: string): void {
  const result = spawnSync("git", gitArgs, {
    encoding: "utf8",
    ...(input === undefined ? {} : { input }),
  });
  if (result.status !== 0) {
    throw new Error(`git ${gitArgs.join(" ")} failed: ${result.stderr}`);
  }
}

function parseScript(text: string): Script {
  const value: unknown = JSON.parse(text);
  if (!isScript(value)) throw new Error("script.json holds no script");
  return value;
}

// installStubClaude writes the script from a typed value.
function isScript(value: unknown): value is Script {
  return (
    typeof value === "object" &&
    value !== null &&
    "calls" in value &&
    Array.isArray(value.calls)
  );
}
