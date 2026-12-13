---
title: Walking skeleton
---

The thinnest drain that runs end to end ([rewrite plan](../../rewrite-plan.md), stage 2). `drain run <feature>` reads a feature's local stories and runs each ready story through the whole story pipeline. After the last story it runs the feature review, then delivers in `branch` mode. As it goes, it keeps the ledger, each story run's state and each story's status up to date.

No model takes part. A stub `claude` that replays a script stands in for Claude Code, and a test sandbox provider runs sandcastle's sandbox commands in a temp folder on the host. So sandcastle's bundle-in and patch-out sync, drain's command wrappers and the parsing of structured results all run for real, on Windows, macOS and Linux. One end-to-end test drains a small feature in a scratch repo, and every story extends it.

Not in this feature:

- **Stage 3:** real Claude, drain's Docker provider with its images and caches, and the credential self-test.
- **Stage 4:** the `pr` and `merge` delivery modes, the GitHub tracker, resume and `--restart`, `status`, `report`, `init` with the published JSON Schema, `doctor`, config and prompt overrides, experiment labels, and pruning old transcripts.

These stories are built by hand, one pull request per story in number order, test-first with the `tdd` skill at the seams each story names. A story's pull request also sets its `status` to `drained`.
