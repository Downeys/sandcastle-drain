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
- **Story branches.** Each story run works on its own story branch, cut from the tip of the feature branch. A drained story is squashed into the feature branch as one commit. drain makes that commit on the host, so it is signed like any of the user's commits.
  - The commit's subject is the one the implementer's result proposes, in the target repo's conventions, or the story's title if it proposes none. Its body is the implementer's summary ([ADR 0004](0004-story-pipeline-and-loop-limits.md)).
  - The feature review's polish lands the same way, as one commit. Its subject is the one the polisher's result proposes, or a fixed subject that names the feature review ([ADR 0005](0005-finding-categories-and-triage.md)).
- **Needs human.** A story that needs a human keeps its branch. When a person sets the story back to ready, the next drain starts it fresh and keeps the old branch as `<branch>-attempt-<n>`.
- **Delivery modes.** The delivery mode decides how the feature reaches people:
  - `branch`: drain leaves the feature branch in the local repo and pushes nothing.
  - `pr` (the default): drain pushes the feature branch and opens a draft pull request after the first drained story. It rewrites the description after every story, and marks the pull request ready after the feature review. drain never merges it.
  - `merge` (for personal repos): the same as `pr`, and then drain merges the pull request with a merge commit. `main` gets one squashed commit per story, the merges of `main` into the feature branch, and the final merge commit.
- **Closing stories.** A pull request's description lists `Closes #N` for every drained story that GitHub tracks. The stories then close when the feature merges, whoever merges it.

## Considered options

- **Rebasing the feature branch onto `main`:** rejected. It rewrites history under an open pull request, which merging `main` in doesn't.
