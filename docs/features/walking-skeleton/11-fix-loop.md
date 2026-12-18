---
title: Run the checks and the fix loop
status: drained
dependencies: [result-retries, ledger, story-run-state]
---

A story is green only when the target repo's own checks pass ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md)). This story adds the repo's checks and setup command to `config.yaml`. drain runs setup before the implementer and the full checks after it, then runs the fixer until the checks pass, the same failure repeats, or the fixer has run five times.

## Acceptance criteria

- `config.yaml` names the target repo's checks in two check tiers, `fast` and `full`, and its setup command. drain refuses to start without at least one full check.
- Setup runs once per story, in the sandbox, before the implementer. If it fails, the story needs a human, with setup's output.
- The implementer's prompt lists the fast checks, to run while it works.
- After the implementer, the full checks run in the sandbox. Each check run adds a ledger line with the check, its tier, duration, result and failure fingerprint.
- While the full checks fail, the fixer gets the failing checks' output, and then the full checks run again. The fixer starts a session of its own, and resumes it on every later round of the fix loop.
- The fix loop stops at the first of:
  - the full checks pass
  - the failure fingerprint is the same as the previous round's
  - the fixer has run 5 times
- A story whose checks still fail needs a human, and none of it lands on the feature branch.
- A failure fingerprint names the failing checks and why they failed. Two runs that differ only in timings, durations or temp paths get the same fingerprint.
- The fixer returns no structured result, because the checks judge its work.
- The output of the latest full checks is kept for the lenses (story 12). The fix loop's rounds and failure fingerprints are part of the story run's state.
- In the end-to-end test, a full check fails after the stub's implementer, and the stub's fixer makes it pass. The story drains with the fixer's commit.

## Seams under test

- **Domain: the fix loop's stop rule and the failure fingerprint**, as unit tests with sample check output: catches each stop condition, and what the fingerprint ignores.
- **The `CheckRunner` contract's suite**, run against its fake and against the adapter that runs checks in the sandbox: catches exit codes, captured output and setup failures.
- **The use case**, with fakes: catches a story still red after five fixer runs, and a loop that stops early on a repeated fingerprint.
- **The end-to-end test**: catches the loop on real checks in the test sandbox.

## Notes

- Checks run through `Sandbox.exec()`, which syncs nothing back. Only an agent call's `Sandbox.run()` brings commits to the host.
- The fixer resumes its session with `--resume` in `claudeCode()`'s `extraArgs`, as story 06's retries do.
- Check run lines join the ledger with `kind: "check-run"`, beside story 09's `kind: "agent-call"` lines. `LedgerLine` gains that variant, and the JSON Lines ledger writes its keys in a fixed order, as it does for agent calls.
- Checks that need Docker or outside services stay in the repo's pull-request CI ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md)).
- Since story 10, each completed step saves the session of its last agent call, from `AgentCall.session`. The fixer's steps add theirs, and the fix loop's rounds and failure fingerprints join `StoryRun`.
