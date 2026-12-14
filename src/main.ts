#!/usr/bin/env node
// drain's composition root (ADR 0002): it builds the adapters and hands them
// to the use cases.
import { drainFeature } from "./application/drain-feature/drain-feature.ts";
import { HostGit } from "./infrastructure/host-git/host-git.ts";
import { LocalTracker } from "./infrastructure/local-tracker/local-tracker.ts";
import { gitConfigEntries } from "./infrastructure/sandcastle-agent-runner/utils/git-config-entries.ts";
import { runCli } from "./presentation/cli/cli.ts";

// Host git keeps the CRs in the patches that sandcastle applies (ADR 0003).
Object.assign(
  process.env,
  gitConfigEntries(process.env, { "am.keepcr": "true" }),
);

const tracker = new LocalTracker({ root: process.cwd() });
const git = new HostGit({ root: process.cwd() });

// An exit code rather than process.exit(), so the output is written in full.
process.exitCode = await runCli(process.argv.slice(2), {
  // drain's sandbox arrives in stage 3.
  drainFeature: (feature) =>
    drainFeature(feature, { tracker, git, agentRunner: undefined }, () => {}),
  stdout: process.stdout,
  stderr: process.stderr,
});
