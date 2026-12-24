import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "vitest";
import { createScratchRepo } from "../utils/scratch-repo.ts";
import { STUB_CLAUDE_CLI } from "./constants/stub-claude-cli.ts";
import recorded from "./fixtures/recorded-events.json" with { type: "json" };
import { installStubClaude } from "./stub-claude.ts";
import type { Script } from "./types/script.ts";
import type { StubClaude } from "./types/stub-claude.ts";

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

test("a call with --resume and --fork-session reports a new session", async () => {
  const resumed = "2c4e6a8b-0d1f-4a3b-8c5d-7e9f1a3b5c7d";
  const { events } = await runStub({
    script: { calls: [{ promptContains: "Try another way" }] },
    prompt: "Try another way.",
    args: [...CLAUDE_ARGS, "--resume", resumed, "--fork-session"],
  });

  const sessions = new Set(events.map((event) => event["session_id"]));
  expect(sessions.size).toBe(1);
  expect(sessions.has(resumed)).toBe(false);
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

test("each call gets the scripted answer for its text and for how many earlier calls had that text", async () => {
  const stub = await installStubClaude({
    calls: [
      { promptContains: "Implement", result: { result: "first story" } },
      {
        promptContains: "Implement",
        matchesBefore: 1,
        result: { result: "second story" },
      },
      { promptContains: "Fix the checks", result: { result: "fixed" } },
    ],
  });
  const cwd = (await createScratchRepo()).path;

  const answers: unknown[] = [];
  for (const prompt of [
    "Implement story one.",
    "Fix the checks.",
    "Implement story two.",
  ]) {
    const { events } = await runStub({ stub, cwd, prompt });
    answers.push(events.at(-1)?.["result"]);
  }

  expect(answers).toEqual(["first story", "fixed", "second story"]);
});

test("a scripted call with several texts answers only a prompt that holds every one, and counts only the earlier prompts that held every one", async () => {
  const stub = await installStubClaude({
    calls: [
      {
        promptContains: ["You are the implementer", "story one"],
        result: { result: "implemented" },
      },
      {
        promptContains: ["You are the implementer", "story one"],
        matchesBefore: 1,
        result: { result: "implemented again" },
      },
      {
        promptContains: ["You are a lens", "story one"],
        result: { result: "reviewed" },
      },
    ],
  });
  const cwd = (await createScratchRepo()).path;

  const answers: unknown[] = [];
  for (const prompt of [
    "You are the implementer of story one.",
    "You are a lens on story one.",
    "You are the implementer of story one, once more.",
  ]) {
    const { events } = await runStub({ stub, cwd, prompt });
    answers.push(events.at(-1)?.["result"]);
  }

  expect(answers).toEqual(["implemented", "reviewed", "implemented again"]);
});

test("a call that no scripted call answers fails, says so, and is still recorded", async () => {
  const { stub, exitCode, stderr, events } = await runStub({
    script: { calls: [{ promptContains: "Implement the story" }] },
    prompt: "Review the story.",
  });

  expect({
    exitCode,
    events,
    stderr: stderr.includes("no scripted call answers"),
    recorded: (await stub.invocations()).length,
  }).toEqual({ exitCode: 1, events: [], stderr: true, recorded: 1 });
});

test("a call that two scripted calls answer fails and says so", async () => {
  const { exitCode, stderr, events } = await runStub({
    script: {
      calls: [{ promptContains: "Review" }, { promptContains: "security" }],
    },
    prompt: "Review the story for security.",
  });

  expect({
    exitCode,
    events,
    stderr: stderr.includes("2 scripted calls answer"),
  }).toEqual({ exitCode: 1, events: [], stderr: true });
});

test("the stub takes every flag sandcastle's claudeCode() can build, and the --disallowedTools drain adds for a lens", async () => {
  const { exitCode, stderr } = await runStub({
    script: { calls: [{ promptContains: "Implement the story" }] },
    prompt: "Implement the story.",
    args: [
      "--print",
      "--verbose",
      "--permission-mode",
      "acceptEdits",
      "--dangerously-skip-permissions",
      "--output-format",
      "stream-json",
      "--model",
      "claude-stub-5",
      "--effort",
      "high",
      "--max-turns",
      "40",
      "--max-budget-usd",
      "2.5",
      "--resume",
      "2c4e6a8b-0d1f-4a3b-8c5d-7e9f1a3b5c7d",
      "--fork-session",
      "--settings",
      '{"cleanupPeriodDays":30}',
      "--disallowedTools",
      "Edit,Write,NotebookEdit",
    ],
  });

  expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: "" });
});

test.each([
  {
    wrong: "an unknown flag",
    args: [...CLAUDE_ARGS, "--allowedTools", "Bash"],
    named: "--allowedTools",
  },
  {
    wrong: "a stray argument",
    args: [...CLAUDE_ARGS, "Implement the story."],
    named: "Implement the story.",
  },
  {
    wrong: "a flag without its value",
    args: [...CLAUDE_ARGS, "--resume"],
    named: "--resume",
  },
  {
    wrong: "no --print",
    args: CLAUDE_ARGS.filter((arg) => arg !== "--print"),
    named: "--print",
  },
  {
    wrong: "no --verbose",
    args: CLAUDE_ARGS.filter((arg) => arg !== "--verbose"),
    named: "--verbose",
  },
  {
    wrong: "another output format",
    args: CLAUDE_ARGS.map((arg) => (arg === "stream-json" ? "json" : arg)),
    named: "--output-format",
  },
])(
  "a call with $wrong fails, names it, and is still recorded",
  async ({ args, named }) => {
    const { stub, exitCode, stderr, events } = await runStub({
      script: { calls: [{ promptContains: "Implement the story" }] },
      prompt: "Implement the story.",
      args,
    });

    expect({
      exitCode,
      events,
      named: stderr.includes(named),
      recorded: (await stub.invocations()).length,
    }).toEqual({ exitCode: 1, events: [], named: true, recorded: 1 });
  },
);

/** A call that reports its limits, compacts, then hits the subscription limit. */
const LIMIT_HIT: Script = {
  calls: [
    {
      promptContains: "Implement the story",
      stream: [
        { rateLimit: { status: "allowed_warning", resetsAt: 1_797_138_600 } },
        { text: "Writing the first test." },
        { compaction: { pre_tokens: 180_000, post_tokens: 40_000 } },
        {
          rateLimitError: "You've hit your session limit · resets 4:30am (UTC)",
        },
      ],
    },
  ],
};

test("on request, a call prints a rate-limit event, a compaction and a limit hit where the script puts them", async () => {
  const { events } = await runStub({
    script: LIMIT_HIT,
    prompt: "Implement the story.",
  });

  expect(events).toMatchObject([
    { type: "system", subtype: "init" },
    {
      type: "rate_limit_event",
      rate_limit_info: { status: "allowed_warning", resetsAt: 1_797_138_600 },
    },
    {
      type: "assistant",
      message: { content: [{ type: "text", text: "Writing the first test." }] },
    },
    {
      type: "system",
      subtype: "compact_boundary",
      compact_metadata: { pre_tokens: 180_000, post_tokens: 40_000 },
    },
    {
      type: "assistant",
      message: {
        model: "<synthetic>",
        content: [
          {
            type: "text",
            text: "You've hit your session limit · resets 4:30am (UTC)",
          },
        ],
      },
      error: "rate_limit",
    },
    { type: "result" },
  ]);
});

test("every key of a rate-limit event, a compaction and a limit hit is one Claude Code prints too", async () => {
  const { events } = await runStub({
    script: LIMIT_HIT,
    prompt: "Implement the story.",
  });

  const [, rateLimit, , compaction, limitHit] = events;
  expect({
    rateLimit: shapeMismatches(rateLimit, recorded.events.rateLimitEvent),
    compaction: shapeMismatches(compaction, recorded.events.compactBoundary),
    limitHit: shapeMismatches(limitHit, recorded.events.rateLimitError),
  }).toEqual({ rateLimit: [], compaction: [], limitHit: [] });
});

test("a rate-limit event's reset given in seconds from now is that long after the stub prints it, at the top level and in each window", async () => {
  const before = Math.floor(Date.now() / 1000);
  const { events } = await runStub({
    script: {
      calls: [
        {
          promptContains: "Implement the story",
          stream: [
            {
              rateLimit: {
                status: "rejected",
                resetsAt: { secondsFromNow: 60 },
                rateLimitType: "five_hour",
                unifiedWindows: {
                  five_hour: {
                    utilization: 1,
                    resetsAt: { secondsFromNow: 60 },
                    status: "rejected",
                  },
                  seven_day: {
                    utilization: 0.3,
                    resetsAt: { secondsFromNow: 3_600 },
                    status: "allowed",
                  },
                },
              },
            },
          ],
        },
      ],
    },
    prompt: "Implement the story.",
  });
  const after = Math.ceil(Date.now() / 1000);

  const inAMinute = secondsBetween(before + 60, after + 60);
  expect(events[1]).toMatchObject({
    rate_limit_info: {
      status: "rejected",
      resetsAt: inAMinute,
      rateLimitType: "five_hour",
      unifiedWindows: {
        five_hour: { utilization: 1, resetsAt: inAMinute, status: "rejected" },
        seven_day: {
          utilization: 0.3,
          resetsAt: secondsBetween(before + 3_600, after + 3_600),
          status: "allowed",
        },
      },
    },
  });
});

test("a scripted result's fields replace the defaults, and a result that is an error exits 1", async () => {
  const usage = {
    "claude-stub-5": {
      inputTokens: 1_200,
      outputTokens: 340,
      cacheReadInputTokens: 52_000,
      cacheCreationInputTokens: 4_100,
      costUSD: 0.42,
    },
  };
  const { exitCode, events } = await runStub({
    script: {
      calls: [
        {
          promptContains: "Implement the story",
          result: {
            subtype: "error_max_turns",
            is_error: true,
            terminal_reason: "max_turns",
            num_turns: 30,
            modelUsage: usage,
            model_usage_since_last_result: usage,
          },
        },
      ],
    },
    prompt: "Implement the story.",
  });

  expect({ exitCode, result: events.at(-1) }).toMatchObject({
    exitCode: 1,
    result: {
      type: "result",
      subtype: "error_max_turns",
      is_error: true,
      terminal_reason: "max_turns",
      num_turns: 30,
      modelUsage: usage,
      model_usage_since_last_result: usage,
    },
  });
  expect(shapeMismatches(events.at(-1), recorded.events.result)).toEqual([]);
});

test("a scripted exit code wins over the result's", async () => {
  const { exitCode } = await runStub({
    script: { calls: [{ promptContains: "Implement the story", exitCode: 2 }] },
    prompt: "Implement the story.",
  });

  expect(exitCode).toBe(2);
});

test("a call cut off before its result event prints its stream without one, and exits 1", async () => {
  const { exitCode, events } = await runStub({
    script: {
      calls: [
        {
          promptContains: "Implement the story",
          stream: [{ text: "Working on it." }, { compaction: {} }],
          cutOff: true,
        },
      ],
    },
    prompt: "Implement the story.",
  });

  expect({ exitCode, events }).toMatchObject({
    exitCode: 1,
    events: [
      { type: "system", subtype: "init" },
      { type: "assistant" },
      { type: "system", subtype: "compact_boundary" },
    ],
  });
  expect(events).toHaveLength(3);
});

test("a call that fails before it starts prints no events, and exits 1", async () => {
  const { exitCode, events } = await runStub({
    script: {
      calls: [
        {
          promptContains: "Implement the story",
          stream: [{ text: "Working on it." }],
          failsToStart: true,
        },
      ],
    },
    prompt: "Implement the story.",
  });

  expect({ exitCode, events }).toEqual({ exitCode: 1, events: [] });
});

test("a call's result event leaves out the fields the script names, and keeps the rest", async () => {
  const { events } = await runStub({
    script: {
      calls: [
        {
          promptContains: "Implement the story",
          result: { num_turns: 12 },
          resultWithout: ["model_usage_since_last_result", "terminal_reason"],
        },
      ],
    },
    prompt: "Implement the story.",
  });

  const result = events.at(-1) ?? {};
  expect(result).toMatchObject({ type: "result", num_turns: 12 });
  expect(Object.keys(result)).toEqual(
    expect.arrayContaining(["modelUsage", "is_error", "session_id"]),
  );
  expect(Object.keys(result)).not.toContain("model_usage_since_last_result");
  expect(Object.keys(result)).not.toContain("terminal_reason");
});

test("a call that commits and then hits the limit leaves its commit in its working folder", async () => {
  const repo = await createScratchRepo();
  const { exitCode } = await runStub({
    script: {
      calls: [
        {
          promptContains: "Implement the story",
          commits: [
            {
              message: "test: greet the reader",
              files: { "test/greeting.test.txt": "expects a greeting\n" },
            },
          ],
          stream: [
            {
              rateLimitError:
                "You've hit your session limit · resets 4:30am (UTC)",
            },
          ],
          result: { is_error: true, api_error_status: 429 },
        },
      ],
    },
    prompt: "Implement the story.",
    cwd: repo.path,
  });

  expect({
    exitCode,
    lastCommit: await repo.git("log", "-1", "--format=%s"),
  }).toEqual({ exitCode: 1, lastCommit: "test: greet the reader" });
});

test("a call leaves its uncommitted files behind, tracked edits and new files alike, byte for byte", async () => {
  const repo = await createScratchRepo();
  const edit = "# Scratch repo\r\nEdited, with CRLF.\r\n";

  await runStub({
    script: {
      calls: [
        {
          promptContains: "Implement the story",
          commits: [
            {
              message: "feat: greet the reader",
              files: { "src/greeting.txt": "Hello, reader.\n" },
            },
          ],
          uncommitted: {
            "README.md": edit,
            "notes/todo.txt": "Left behind.\n",
          },
        },
      ],
    },
    prompt: "Implement the story.",
    cwd: repo.path,
  });

  expect({
    lastCommit: await repo.git("log", "-1", "--format=%s"),
    edited: await repo.git("diff", "--name-only"),
    untracked: await repo.git("ls-files", "--others", "--exclude-standard"),
    readme: await readFile(path.join(repo.path, "README.md"), "utf8"),
  }).toEqual({
    lastCommit: "feat: greet the reader",
    edited: "README.md",
    untracked: "notes/todo.txt",
    readme: edit,
  });
});

test("a call runs its git commands in its working folder after its commits and files, such as one that moves a branch", async () => {
  const repo = await createScratchRepo();

  await runStub({
    script: {
      calls: [
        {
          promptContains: "Review the story",
          commits: [
            {
              message: "feat: greet the reader",
              files: { "src/greeting.txt": "Hello, reader.\n" },
            },
          ],
          uncommitted: { "notes/todo.txt": "Left behind.\n" },
          git: [
            ["add", "notes/todo.txt"],
            ["update-ref", "refs/heads/reviewed", "HEAD"],
          ],
        },
      ],
    },
    prompt: "Review the story.",
    cwd: repo.path,
  });

  expect({
    staged: await repo.git("diff", "--cached", "--name-only"),
    reviewed: await repo.git("log", "-1", "--format=%s", "reviewed"),
  }).toEqual({ staged: "notes/todo.txt", reviewed: "feat: greet the reader" });
});

test("a call leaves a file given in base64 with exactly those bytes, such as Latin-1 text", async () => {
  const repo = await createScratchRepo();
  // "café\n" in Latin-1, which isn't valid UTF-8.
  const latin1 = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]);

  await runStub({
    script: {
      calls: [
        {
          promptContains: "Implement the story",
          uncommitted: {
            "notes/latin1.txt": { base64: latin1.toString("base64") },
          },
        },
      ],
    },
    prompt: "Implement the story.",
    cwd: repo.path,
  });

  expect(await readFile(path.join(repo.path, "notes", "latin1.txt"))).toEqual(
    latin1,
  );
});

test("calls that run in parallel each get the answer for their own text", async () => {
  const lenses = ["completeness", "conventions", "security", "UI/UX"];
  const stub = await installStubClaude({
    calls: lenses.map((lens) => ({
      promptContains: `the ${lens} lens`,
      result: { result: `${lens} findings` },
    })),
  });
  const cwd = (await createScratchRepo()).path;

  const runs = await Promise.all(
    lenses.map((lens) =>
      runStub({
        stub,
        cwd,
        prompt: `Review the story through the ${lens} lens.`,
      }),
    ),
  );

  expect(runs.map(({ events }) => events.at(-1)?.["result"])).toEqual(
    lenses.map((lens) => `${lens} findings`),
  );
});

test(
  "calls with the same text that run in parallel each take a turn of their own",
  async () => {
    // Enough calls that a claim of the next number that isn't atomic collides.
    const turns = Array.from({ length: 24 }, (_, turn) => turn);
    const stub = await installStubClaude({
      calls: turns.map((turn) => ({
        promptContains: "Implement the story",
        matchesBefore: turn,
        result: { result: `turn ${turn}` },
      })),
    });
    const cwd = (await createScratchRepo()).path;

    const runs = await Promise.all(
      turns.map(() => runStub({ stub, cwd, prompt: "Implement the story." })),
    );

    // As many distinct answers as calls: no turn was taken twice.
    const answers = new Set(
      runs.map(({ events }) => events.at(-1)?.["result"]),
    );
    expect({
      answers,
      recorded: (await stub.invocations()).length,
    }).toEqual({
      answers: new Set(turns.map((turn) => `turn ${turn}`)),
      recorded: turns.length,
    });
  },
  // Windows starts 24 Node processes slowly, past vitest's 5 s default.
  60_000,
);

/** Unix seconds from `from` to `to`, both included. */
function secondsBetween(from: number, to: number): unknown {
  return expect.toSatisfy(
    (seconds: unknown) =>
      typeof seconds === "number" && seconds >= from && seconds <= to,
    `between ${from} and ${to}`,
  );
}

type StubRun = {
  readonly stub: StubClaude;
  readonly exitCode: number | null;
  readonly stderr: string;
  readonly events: readonly Readonly<Record<string, unknown>>[];
};

/**
 * Runs the stub's command line once, as sandcastle's command would, with the
 * prompt on stdin. It installs a stub with the script unless given one, and
 * runs in a new scratch repo unless given a folder.
 */
async function runStub(
  options: {
    readonly prompt: string;
    readonly args?: readonly string[];
    readonly cwd?: string;
  } & (
    | { readonly script: Script; readonly stub?: never }
    | { readonly stub: StubClaude; readonly script?: never }
  ),
): Promise<StubRun> {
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
      const keyPath = at === "" ? key : `${at}.${key}`;
      if (MODEL_MAPS.has(keyPath)) {
        const recordedEntries = Object.values(recording[key] ?? {});
        return isRecord(value)
          ? Object.entries(value).flatMap(([model, usage]) =>
              recordedEntries.some(
                (entry) => shapeMismatches(usage, entry).length === 0,
              )
                ? []
                : [`${keyPath}.${model}: matches no recorded entry`],
            )
          : [`${keyPath}: not an object`];
      }
      return key in recording
        ? shapeMismatches(value, recording[key], keyPath)
        : [`${keyPath}: not in the recording`];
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
