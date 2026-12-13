---
title: Run a scripted agent call through real sandcastle on any host
status: drained
dependencies: []
---

drain's tests never reach a model ([testing rules](../../../.claude/rules/testing.md)). This story builds what stands in for one: a stub `claude` that replays a script, and a test sandbox provider that runs sandcastle's sandbox commands in a temp folder on the host. Together they let a test run a real `Sandbox.run()`, with sandcastle's bundle-in and patch-out sync, on Windows, macOS and Linux. Both live in `test/` and never ship. Stage 3 replaces the provider with drain's Docker provider ([ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md)), and the stub stays.

## Acceptance criteria

- The stub is the `claude` on the test provider's `PATH`, ahead of any other, so the command that sandcastle's `claudeCode()` builds runs it. The stub reads its prompt from stdin to the end, and accepts every flag drain passes, `--resume <session>` included.
- A script lists the agent calls a test expects. Each entry names the call it answers by text its prompt must contain, and by how many matching calls came before it, so calls that run in parallel replay the same way every time.
- For each agent call, the script sets:
  - the stream events the stub prints, in Claude Code's `stream-json` shapes: `system/init` with a session id, assistant text, and a `result` event with `result`, `subtype`, `is_error`, `terminal_reason`, `num_turns`, `modelUsage` and `model_usage_since_last_result`. On request, the stub also prints `compact_boundary`, `rate_limit_event`, and an assistant event that carries `"error": "rate_limit"`.
  - the files the stub writes, the commits it makes, and the files it leaves uncommitted
  - its exit code
- A call with `--resume <session>` reports that same session id.
- The stub records every invocation (its arguments, prompt, working folder and environment) where a test can read them back.
- The test provider is built on sandcastle's `createIsolatedSandboxProvider`. Each drain gets a temp root, and each story gets a folder and a Claude configuration folder of its own inside it. Commands run with `sh` (Git for Windows' `sh` on Windows, never WSL's `bash`), and their output streams back line by line.
- Nothing a test runs reads or writes the host's own git or Claude configuration. The provider keeps `HOME` and the global git config inside its temp root.
- A test opens a sandbox on a scratch repo's story branch and runs one scripted agent call that commits a file. The commit reaches the host's story branch through sandcastle's real sync. The test passes in CI on Windows, macOS and Linux.
- A passing test run prints the test reporter's output and nothing else.

## Seams under test

- **The stub and the test provider through a real `Sandbox.run()`**, in a test under `test/`: catches sync, quoting, path and `PATH` problems on each system; misses anything specific to Docker, which stage 3 covers.
- **The stub's own command line**, given a script and a prompt: catches stream events that don't match Claude Code's shapes; misses whether drain reads them correctly, which later stories cover.

## Notes

- sandcastle 0.19's `claudeCode()` runs `claude --print --verbose --dangerously-skip-permissions --output-format stream-json --model <model>`, followed by any of `--effort`, `--max-turns`, `--max-budget-usd`, `--resume`, `--settings` and extra arguments. The prompt goes in on stdin. sandcastle's stream parser reads only the session id from `system/init`, the assistant text and tool calls, and the `result` text.
- An isolated provider receives real POSIX commands from sandcastle: `mktemp -d`, `git clone` of a bundle, `rm` and `mv`, `git format-patch`, `ls -1`, `git diff HEAD`, `git ls-files --others` and `git update-ref`. On Windows the paths these commands print are MSYS paths, which `copyIn` and `copyFileOut` must translate.
- Every `Sandbox.run()` runs `git config --global` for `safe.directory`, `user.name` and `user.email`, and copies the identity from the target repo. CI runners have no global identity, so scratch repos set a local one.
- sandcastle writes the prompt to stdin without handling `EPIPE`, so the stub reads all of stdin before it exits.
- The event shapes come from spike 4's recorded events, in `results/*.json` on the local `spike/agent-call-settings` branch. [ADR 0008](../../adr/0008-token-ledger-and-experiment-labels.md) describes the `result` event's fields, [ADR 0007](../../adr/0007-compact-early-instead-of-splitting.md) a compaction's events, and [ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md) the subscription limit's.
