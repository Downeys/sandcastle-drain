#!/usr/bin/env node
// drain's composition root (ADR 0002): it builds the adapters and hands them
// to the use cases.
import { drainFeature } from "./application/drain-feature/drain-feature.ts";
import path from "node:path";
import { HostGit } from "./infrastructure/host-git/host-git.ts";
import { LocalTracker } from "./infrastructure/local-tracker/local-tracker.ts";
import { RUNS_FOLDER } from "./infrastructure/constants/runs-folder.ts";
import { SandcastleAgentRunner } from "./infrastructure/sandcastle-agent-runner/sandcastle-agent-runner.ts";
import type { SandboxProviderFactory } from "./infrastructure/sandcastle-agent-runner/types/sandbox-provider-factory.ts";
import { gitConfigEntries } from "./infrastructure/sandcastle-agent-runner/utils/git-config-entries.ts";
import { YamlConfigSource } from "./infrastructure/yaml-config-source/yaml-config-source.ts";
import { runCli } from "./presentation/cli/cli.ts";

/**
 * Runs drain on the repo in the working folder, and returns its exit code.
 * Without a sandbox provider, which drain's own arrives with in stage 3, it
 * runs no story.
 */
export async function main(
  argv: readonly string[],
  {
    sandboxProvider,
  }: { readonly sandboxProvider?: SandboxProviderFactory } = {},
): Promise<number> {
  // Host git keeps the CRs in the patches that sandcastle applies (ADR 0003).
  Object.assign(
    process.env,
    gitConfigEntries(process.env, { "am.keepcr": "true" }),
  );

  const root = process.cwd();
  const config = new YamlConfigSource({ root });
  const tracker = new LocalTracker({ root, now: () => new Date() });
  const git = new HostGit({ root });
  const agentRunner =
    sandboxProvider === undefined
      ? undefined
      : new SandcastleAgentRunner({
          root,
          sandboxProvider,
          logs: path.join(root, RUNS_FOLDER, drainId(new Date())),
          now: () => new Date(),
        });

  return runCli(argv, {
    drainFeature: (feature, onEvent) =>
      drainFeature(feature, { config, tracker, git, agentRunner }, onEvent),
    stdout: process.stdout,
    stderr: process.stderr,
  });
}

/**
 * A drain's id: the UTC time it started, to the second, such as
 * `2026-12-14T103205Z`, without the colons that Windows doesn't allow in a
 * folder's name.
 */
function drainId(started: Date): string {
  return started
    .toISOString()
    .replace(/\.\d+Z$/u, "Z")
    .replaceAll(":", "");
}

if (import.meta.main) {
  // An exit code rather than process.exit(), so the output is written in full.
  process.exitCode = await main(process.argv.slice(2));
}
