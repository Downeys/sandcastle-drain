---
status: accepted
---

# One branch and one pull request per feature

drain 0.5.0 opened a pull request per issue and merged each one automatically. That approach has problems:

- Stacks of per-story pull requests are painful to review and to keep rebased.
- Many teams don't allow automatic merges at all.

One pull request per feature reviews well.

## Decision

- **Feature branch.** Each feature has one branch, `feature/<slug>`. At the start of every drain, drain merges `main` into it on the host. A conflict stops the drain for a person to resolve.
  - The merge fast-forwards when the feature branch has nothing of its own, as `git merge` does. A merge commit is signed under the same rule as a squash commit.
  - drain moves the feature branch only with git's plumbing (`merge-tree --write-tree`, `commit-tree` and `update-ref`), which needs git 2.38 or later. It never checks the branch out, so no hook or filter runs and the user's checkout stays as it was. drain refuses to start while any worktree has the feature branch checked out.
- **Story branches.** Each story run works on its own story branch, cut from the tip of the feature branch. A drained story is squashed into the feature branch as one commit. drain makes that commit on the host, so it is signed like any of the user's commits.
  - The commit's subject is the one the implementer's result proposes, in the target repo's conventions, or the story's title if it proposes none. Its body is the implementer's summary ([ADR 0004](0004-story-pipeline-and-loop-limits.md)).
  - The commit's message ends with a `Drain-Story: <story id>` trailer. A later drain reads these trailers on the feature branch, to give each implementer the summaries of the stories drained before it.
  - A story whose feature branch moved, or was checked out, while it ran needs a human. Its work stays on its story branch.
  - The feature review works on its own branch, `feature-review/<slug>`, cut from the feature branch. Its polish lands the same way, as one commit, when its fix loop ends green and the polish changed something ([ADR 0004](0004-story-pipeline-and-loop-limits.md)).
    - Its subject is the one the polisher's result proposes, or `Polish the feature review's findings` if it proposes none ([ADR 0005](0005-finding-categories-and-triage.md)).
    - Its body lists each finding the polisher fixed, `- <summary>` on one line each, and is left out when it fixed none.
    - Its message ends with a `Drain-Feature-Review: <slug>` trailer, which names no story, so a later drain doesn't count it among the drained stories.
- **Signing.** drain's own squash and merge commits are signed when the user's git config signs commits, with the user's own signing settings. The commits that sandcastle brings back to the host are never signed.
  - `git am` honours `commit.gpgSign`. Signing every commit that sandcastle applies would ask for a passphrase in the middle of a drain, once for each commit. So drain adds `commit.gpgSign=false` to the `GIT_CONFIG_*` entries that every git command sandcastle starts on the host inherits ([ADR 0003](0003-isolated-docker-sandbox-and-host-credentials.md)).
  - drain reads the user's `commit.gpgSign` once, at startup, before it adds its own entries.
  - The unsigned commits stay on local story branches, and a drained story lands as its squash commit. So nothing unsigned reaches the feature branch.
- **Needs human.** A story that needs a human keeps its branch. When a person sets the story back to ready, the next drain starts it fresh and keeps the old branch as `<branch>-attempt-<n>`. A later drain's feature review keeps an earlier one's branch the same way.
- **Delivery modes.** The delivery mode decides how the feature reaches people:
  - `branch`: drain leaves the feature branch in the local repo and pushes nothing.
  - `pr` (the default): drain pushes the feature branch and opens a draft pull request after the first drained story. It rewrites the description after every story, and marks the pull request ready after the feature review. drain never merges it.
  - `merge` (for personal repos): the same as `pr`, and then drain merges the pull request with a merge commit. `main` gets one squashed commit per story, the merges of `main` into the feature branch, and the final merge commit.
- **Closing stories.** A pull request's description lists `Closes #N` for every drained story that GitHub tracks. The stories then close when the feature merges, whoever merges it.

## Considered options

- **Rebasing the feature branch onto `main`:** rejected. It rewrites history under an open pull request, which merging `main` in doesn't.
