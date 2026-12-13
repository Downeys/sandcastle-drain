import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, onTestFinished, test } from "vitest";
import manifest from "../package.json" with { type: "json" };

const repo = path.resolve(import.meta.dirname, "..");

// A small onion whose imports all follow ADR 0002's dependency rule.
const legalOnion: Record<string, string> = {
  "src/domain/story.ts": "export type Story = { readonly slug: string };\n",
  "src/domain/story.test.ts": `
    import { test } from "vitest";
    import type { Story } from "./story.ts";
    export type Tested = Story;
    export const t = test;
  `,
  "src/application/ports/agent-runner.ts": `
    import type { Story } from "../../domain/story.ts";
    export type AgentRunner = { run(story: Story): Promise<void> };
  `,
  "src/application/ports/fakes/fake-agent-runner.ts": `
    import type { AgentRunner } from "../agent-runner.ts";
    export const fakeAgentRunner: AgentRunner = { run: async () => {} };
  `,
  "src/application/run-story.ts": `
    import type { Story } from "../domain/story.ts";
    import type { AgentRunner } from "./ports/agent-runner.ts";
    export const runStory = (runner: AgentRunner, story: Story) => runner.run(story);
  `,
  "src/application/run-story.test.ts": `
    import { test } from "vitest";
    import { fakeAgentRunner } from "./ports/fakes/fake-agent-runner.ts";
    import { runStory } from "./run-story.ts";
    export const t = [test, fakeAgentRunner, runStory];
  `,
  "src/infrastructure/sandcastle-agent-runner.ts": `
    import { spawn } from "node:child_process";
    import type { AgentRunner } from "../application/ports/agent-runner.ts";
    export type Runner = AgentRunner;
    export const sandcastleAgentRunner = spawn;
  `,
  "src/presentation/cli.ts": `
    import { runStory } from "../application/run-story.ts";
    export const cli = runStory;
  `,
  "src/main.ts": `
    import { sandcastleAgentRunner } from "./infrastructure/sandcastle-agent-runner.ts";
    import { cli } from "./presentation/cli.ts";
    export const wired = [sandcastleAgentRunner, cli];
  `,
  "test/contracts/agent-runner.contract.ts": `
    import { test } from "vitest";
    import { fakeAgentRunner } from "../../src/application/ports/fakes/fake-agent-runner.ts";
    import { sandcastleAgentRunner } from "../../src/infrastructure/sandcastle-agent-runner.ts";
    export const suite = [test, fakeAgentRunner, sandcastleAgentRunner];
  `,
  // Just enough of vitest for its imports to resolve into node_modules.
  "node_modules/vitest/package.json":
    '{ "name": "vitest", "type": "module", "exports": "./index.js" }\n',
  "node_modules/vitest/index.js": "export const test = () => {};\n",
};

// Imports that break the rule, each with the rule it breaks.
const breaks = [
  {
    rule: "domain-imports-only-domain",
    file: "src/domain/imports-application.ts",
    source: `
      import type { AgentRunner } from "../application/ports/agent-runner.ts";
      export type Runner = AgentRunner;
    `,
  },
  {
    rule: "domain-tests-import-domain-and-vitest",
    file: "src/domain/imports-node.test.ts",
    source: `
      import { readFile } from "node:fs/promises";
      export const read = readFile;
    `,
  },
  {
    rule: "application-imports-only-domain",
    file: "src/application/imports-infrastructure.ts",
    source: `
      import { sandcastleAgentRunner } from "../infrastructure/sandcastle-agent-runner.ts";
      export const runner = sandcastleAgentRunner;
    `,
  },
  {
    rule: "application-tests-import-inward-and-vitest",
    file: "src/application/imports-node.test.ts",
    source: `
      import { join } from "node:path";
      export const joined = join;
    `,
  },
  {
    rule: "infrastructure-imports-application-domain-and-libraries",
    file: "src/infrastructure/imports-presentation.ts",
    source: `
      import { cli } from "../presentation/cli.ts";
      export const run = cli;
    `,
  },
  {
    rule: "presentation-imports-application-and-libraries",
    file: "src/presentation/imports-domain.ts",
    source: `
      import type { Story } from "../domain/story.ts";
      export type Shown = Story;
    `,
  },
  {
    rule: "only-tests-import-vitest-and-fakes",
    file: "src/infrastructure/imports-fake.ts",
    source: `
      import { fakeAgentRunner } from "../application/ports/fakes/fake-agent-runner.ts";
      export const runner = fakeAgentRunner;
    `,
  },
  {
    rule: "only-tests-import-vitest-and-fakes",
    file: "src/presentation/imports-vitest.ts",
    source: `
      import { test } from "vitest";
      export const t = test;
    `,
  },
  {
    rule: "every-file-is-in-a-layer",
    file: "src/shared/clock.ts",
    source: "export const now = (): number => Date.now();\n",
  },
];

test("the boundary check fails on every import that breaks the dependency rule, and on nothing else", async () => {
  const onion = await writeOnion({
    ...legalOnion,
    ...Object.fromEntries(breaks.map(({ file, source }) => [file, source])),
  });

  const { status, output } = runBoundaryCheck(onion);

  expect(status).not.toBe(0);
  expect(violations(output)).toEqual(
    breaks.map(({ rule, file }) => `${rule}: ${file}`).toSorted(),
  );
}, 30_000);

// Writes the files to a new temp folder, beside a config that loads the repo's own.
async function writeOnion(files: Record<string, string>): Promise<string> {
  // The real path, because dependency-cruiser reports paths relative to the
  // working folder after resolving symlinks, such as macOS's /var.
  const onion = await realpath(
    await mkdtemp(path.join(tmpdir(), "drain-boundary-check-")),
  );
  onTestFinished(() => rm(onion, { recursive: true, force: true }));

  const config = pathToFileURL(path.join(repo, ".dependency-cruiser.mjs")).href;
  const all = {
    ...files,
    ".dependency-cruiser.mjs": `export { default } from "${config}";\n`,
  };
  for (const [file, source] of Object.entries(all)) {
    const target = path.join(onion, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, source);
  }
  return onion;
}

// Runs the command line of `npm run check:boundaries`, as CI does, in `cwd`.
function runBoundaryCheck(cwd: string): {
  status: number | null;
  output: string;
} {
  const [command, ...args] = manifest.scripts["check:boundaries"].split(" ");
  expect(command).toBe("depcruise");
  const depcruise = path.join(
    repo,
    "node_modules/dependency-cruiser/bin/dependency-cruiser.mjs",
  );

  const result = spawnSync(process.execPath, [depcruise, ...args], {
    cwd,
    encoding: "utf8",
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

// The err reporter prints a line per violation: "error <rule>: <file> → <import>".
function violations(output: string): string[] {
  return [...output.matchAll(/^\s*error (\S+): (\S+)/gm)]
    .map((match) => match.slice(1, 3).join(": "))
    .toSorted();
}
