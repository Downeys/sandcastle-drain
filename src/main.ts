#!/usr/bin/env node
// drain's composition root (ADR 0002): it builds the adapters and hands them
// to the use cases.
import { drainFeature } from "./application/drain-feature/drain-feature.ts";
import { LocalTracker } from "./infrastructure/local-tracker/local-tracker.ts";
import { runCli } from "./presentation/cli/cli.ts";

const tracker = new LocalTracker({ root: process.cwd() });

// An exit code rather than process.exit(), so the output is written in full.
process.exitCode = await runCli(process.argv.slice(2), {
  drainFeature: (feature) => drainFeature(feature, { tracker }),
  stdout: process.stdout,
  stderr: process.stderr,
});
