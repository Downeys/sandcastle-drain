---
title: Land each drained story on the feature branch, in branch mode
status: drained
dependencies: [implementer]
---

The second half of the tracer bullet. A drained story lands on the feature branch as one squashed commit, made on the host so it's signed like any of the user's commits, and the next story starts from there ([ADR 0006](../../adr/0006-feature-branches-and-delivery-modes.md)). In `branch` mode drain pushes nothing, and it never touches the user's own checkout.

## Acceptance criteria

- At the start of every drain, drain merges `main` into an existing feature branch, on the host. A conflict stops the drain before any story and names the conflicting files.
- A drained story lands on the feature branch as one commit, made on the host:
  - its subject is the one the implementer proposed, or the story's title if it proposed none
  - its body is the implementer's summary, then a `Drain-Story` trailer naming the story
  - its author and committer are the user's git identity, and it's signed whenever the user's git config signs commits
- The next story's branch is cut from the feature branch's new tip, so it starts from the stories drained before it.
- The implementer's prompt holds the summaries of every story already drained in the feature, whether in this drain or an earlier one.
- drain pushes nothing: a remote such as `origin` is the same after a drain as before it.
- drain leaves the user's current branch, index and tracked files as they were. From story 07 on, the one exception is each story's status, which drain writes in the story's own file.
- drain refuses to start, saying why, when the feature branch is checked out in any worktree.
- The drain's last line names the feature branch.
- The end-to-end test's scratch repo has a bare `origin`. After the drain, the feature branch holds one new commit with the drained story's changes, and the stub's subject and summary. `main`, `origin`, and the scratch repo's current branch, index and tracked files are unchanged.

## Seams under test

- **The git contract's suite**, run against its fake and against host git on scratch repos: catches mistakes in creating and merging branches, reporting conflicts, squashing, and honouring the user's signing config; misses decisions above the contract.
- **The end-to-end test**: catches a story that doesn't land, or lands where it shouldn't, on every system.

## Notes

- `git commit-tree` ignores `commit.gpgSign`. Its `--no-gpg-sign` only countermands an earlier `-S` (git's documentation). So a squash built with plumbing must pass `-S` itself when the user's config signs, while `git commit` honours the setting.
- Stories run one at a time, so nothing else lands on the feature branch while a story runs. The tree at the tip of a drained story's branch is the tree its squash commit should have.
