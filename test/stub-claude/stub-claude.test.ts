import { spawn } from "node:child_process";
import { expect, test } from "vitest";
import { createScratchRepo } from "../support/scratch-repo.ts";
import recorded from "./recorded-events.json" with { type: "json" };
import type { Script } from "./script.ts";
import {
  installStubClaude,
  STUB_CLAUDE_CLI,
  type StubClaude,
} from "./stub-claude.ts";

/** The command line sandcastle's claudeCode("claude-stub-5") builds, without the prompt. */
const CLAUDE_ARGS = [
  "--print",
  "--verbose",
  "--dangerously-skip-permissions",
  "--output-format",
  "stream-json",
  "--model",
  "claude-stub-5",
];

test("an agent call prints its session's system/init, the assistant's text, then its result", async () => {
  const sessionId = "6f0d2c8e-3b1a-4c5d-9e7f-8a2b4c6d0e1f";
  const { events } = await runStub({
    script: {
      calls: [
        {
          promptContains: "Implement the story",
          sessionId,
          result: { result: "Done." },
        },
      ],
    },
    prompt: "Implement the story.",
  });

  expect(events).toMatchObject([
    { type: "system", subtype: "init", session_id: sessionId },
    {
      type: "assistant",
      message: { content: [{ type: "text", text: "Done." }] },
      session_id: sessionId,
    },
    {
      type: "result",
      subtype: "success",
      is_error: false,
      terminal_reason: "completed",
      num_turns: 1,
      result: "Done.",
      session_id: sessionId,
    },
  ]);
  expect(Object.keys(events[2]?.["modelUsage"] ?? {})).toEqual([
    "claude-stub-5",
  ]);
  expect(
    Object.keys(events[2]?.["model_usage_since_last_result"] ?? {}),
  ).toEqual(["claude-stub-5"]);
});

test("every key of an agent call's events is one Claude Code prints too", async () => {
  const { events } = await runStub({
    script: { calls: [{ promptContains: "Implement the story" }] },
    prompt: "Implement the story.",
  });

  const [init, text, result] = events;
  expect({
    init: shapeMismatches(init, recorded.events.init),
    text: shapeMismatches(text, recorded.events.assistantText),
    result: shapeMismatches(result, recorded.events.result),
  }).toEqual({ init: [], text: [], result: [] });
});

test("the stub reads a long prompt to its end and records it whole", async () => {
  const prompt = `Implement the story.\n${"Acceptance criterion.\n".repeat(50_000)}`;
  const { exitCode, stub } = await runStub({
    script: { calls: [{ promptContains: "Implement the story" }] },
    prompt,
  });

  const [invocation] = await stub.invocations();
  expect({ exitCode, recordedWhole: invocation?.prompt === prompt }).toEqual({
    exitCode: 0,
    recordedWhole: true,
  });
});

test("a call with --resume reports the resumed session on every event", async () => {
  const resumed = "2c4e6a8b-0d1f-4a3b-8c5d-7e9f1a3b5c7d";
  const { events } = await runStub({
    script: { calls: [{ promptContains: "Fix your result" }] },
    prompt: "Fix your result.",
    args: [...CLAUDE_ARGS, "--resume", resumed],
  });

  expect(events.map((event) => event["session_id"])).toEqual([
    resumed,
    resumed,
    resumed,
  ]);
});

test("calls without a scripted session id each start a new session", async () => {
  const script: Script = { calls: [{ promptContains: "Implement the story" }] };
  const runs = await Promise.all([
    runStub({ script, prompt: "Implement the story." }),
    runStub({ script, prompt: "Implement the story." }),
  ]);

  const sessions = runs.map(({ events }) => events[0]?.["session_id"]);
  expect(new Set(sessions).size).toBe(2);
});

type StubRun = {
  readonly stub: StubClaude;
  readonly exitCode: number | null;
  readonly stderr: string;
  readonly events: readonly Readonly<Record<string, unknown>>[];
};

/**
 * Runs the stub's command line once in a scratch repo, as sandcastle's
 * command would, with the prompt on stdin.
 */
async function runStub(options: {
  readonly script: Script;
  readonly prompt: string;
  readonly args?: readonly string[];
  readonly stub?: StubClaude;
  readonly cwd?: string;
}): Promise<StubRun> {
  const stub = options.stub ?? (await installStubClaude(options.script));
  const cwd = options.cwd ?? (await createScratchRepo()).path;
  const child = spawn(
    process.execPath,
    [
      "--disable-warning=ExperimentalWarning",
      STUB_CLAUDE_CLI,
      stub.dir,
      ...(options.args ?? CLAUDE_ARGS),
    ],
    { cwd, stdio: ["pipe", "pipe", "pipe"] },
  );
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
  });
  child.stdin.end(options.prompt);
  const exitCode = await new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });

  const events = stdout
    .split("\n")
    .filter((line) => line !== "")
    .map(parseEvent);
  return { stub, exitCode, stderr, events };
}

function parseEvent(line: string): Readonly<Record<string, unknown>> {
  const event: unknown = JSON.parse(line);
  if (!isRecord(event)) throw new Error(`Not a stream event: ${line}`);
  return event;
}

// Objects keyed by model name, whose keys can't match a recording's.
const MODEL_MAPS = new Set(["modelUsage", "model_usage_since_last_result"]);

/**
 * Where an event's shape strays from a recorded event's: a key the recording
 * doesn't have, or a value of another JSON type. A recorded null matches any
 * value, an array's elements each match some recorded element, and the
 * entries of a model-keyed map match the recorded entries.
 */
function shapeMismatches(
  actual: unknown,
  recording: unknown,
  at = "",
): string[] {
  if (recording === null) return [];
  if (jsonType(actual) !== jsonType(recording)) {
    return [
      `${at || "event"}: ${jsonType(actual)}, recorded ${jsonType(recording)}`,
    ];
  }
  if (Array.isArray(actual) && Array.isArray(recording)) {
    return actual.flatMap((element, index) =>
      recording.some(
        (recordedElement) =>
          shapeMismatches(element, recordedElement).length === 0,
      )
        ? []
        : [`${at}[${index}]: matches no recorded element`],
    );
  }
  if (isRecord(actual) && isRecord(recording)) {
    return Object.entries(actual).flatMap(([key, value]) => {
      const path = at === "" ? key : `${at}.${key}`;
      if (MODEL_MAPS.has(path)) {
        const recordedEntries = Object.values(recording[key] ?? {});
        return isRecord(value)
          ? Object.entries(value).flatMap(([model, usage]) =>
              recordedEntries.some(
                (entry) => shapeMismatches(usage, entry).length === 0,
              )
                ? []
                : [`${path}.${model}: matches no recorded entry`],
            )
          : [`${path}: not an object`];
      }
      return key in recording
        ? shapeMismatches(value, recording[key], path)
        : [`${path}: not in the recording`];
    });
  }
  return [];
}

function jsonType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
