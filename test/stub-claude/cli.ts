// The stub `claude` (docs/features/walking-skeleton/01-stub-claude.md). The
// shim in the stub's bin folder runs it as `node cli.ts <stub folder> <args>`.
// It answers an agent call from the script in the stub's folder, as Claude
// Code would: stream-json events on stdout, and commits in its working folder.
// It uses Node's built-ins only, so it can run anywhere Node does.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { link, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { invocationFile, type Invocation } from "./invocation.ts";
import type { Script, ScriptedCommit } from "./script.ts";
import { streamEvents } from "./stream-events.ts";

const [stubDir = "", ...args] = process.argv.slice(2);

// sandcastle writes the prompt to stdin and doesn't handle EPIPE, so the stub
// reads it to the end before anything else.
const prompt = await readStdin();
await record({ args, prompt, cwd: process.cwd(), env: environment() });

const script = parseScript(
  await readFile(path.join(stubDir, "script.json"), "utf8"),
);

const call = script.calls.find((candidate) =>
  prompt.includes(candidate.promptContains),
);
if (call === undefined) {
  process.stderr.write(
    `stub claude: no scripted call answers this prompt:\n${prompt}\n`,
  );
  process.exitCode = 1;
} else {
  for (const commit of call.commits ?? []) await makeCommit(commit);

  const events = streamEvents(call, {
    sessionId: valueOf("--resume") ?? call.sessionId ?? randomUUID(),
    model: valueOf("--model") ?? "",
    cwd: process.cwd(),
  });
  process.stdout.write(
    events.map((event) => `${JSON.stringify(event)}\n`).join(""),
  );
  process.exitCode = 0;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Adds the invocation to the stub's log under the next free number. The link
 * either claims a number or fails, and the record is whole when it appears,
 * so concurrent calls get the numbers in the order they claim them.
 */
async function record(invocation: Invocation): Promise<void> {
  const dir = path.join(stubDir, "invocations");
  await mkdir(dir, { recursive: true });
  const draft = path.join(dir, `.${randomUUID()}.json`);
  await writeFile(draft, JSON.stringify(invocation));
  for (let number = 0; ; number += 1) {
    try {
      await link(draft, path.join(dir, invocationFile(number)));
      break;
    } catch (error) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "EEXIST"
      )) {
        throw error;
      }
    }
  }
  await rm(draft);
}

function environment(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, value]],
    ),
  );
}

function valueOf(flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index === -1 ? undefined : args[index + 1];
}

async function makeCommit(commit: ScriptedCommit): Promise<void> {
  const files = Object.entries(commit.files);
  for (const [file, content] of files) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  git(["add", "--", ...files.map(([file]) => file)]);
  git(["commit", "--quiet", "--file=-"], commit.message);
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
