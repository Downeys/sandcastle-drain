---
title: Review the whole feature once
status: drained
dependencies: [polish]
---

After the last story, the feature review looks over the whole feature once: three lenses, one polish and the fix loop, and no re-review ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md)). Its polish lands on the feature branch as one commit, as a story's work does ([ADR 0006](../../adr/0006-feature-branches-and-delivery-modes.md)).

## Acceptance criteria

- The feature review runs after the drain's last story, when the drain drained at least one story.
- It reviews `main...feature/<feature>` with three lenses in parallel, each in its own lens copy: conventions, completeness against the feature's description, and security.
- Triage routes their findings as in a story's review round. The routed findings go to one polish and then the fix loop, with no re-review. When triage routes nothing, the feature review ends there and nothing lands.
- Wherever a story's review uses the story's changes, the feature review uses the feature's: in triage's rule for design findings, and as the bounds of the polisher's work.
- The feature review works on a branch of its own, cut from the feature branch, in a sandbox of its own.
- When its fix loop ends green, its changes land on the feature branch as one commit, made on the host like a story's. The commit's subject is the one the polisher's result proposes, or a fixed subject that names the feature review if it proposes none.
- When its fix loop ends red, nothing lands. The feature branch keeps the drained stories, and drain says that the feature review needs a human, with the reason.
- Its deferred and declined findings are kept for the drain summary.
- In the end-to-end test, the feature review runs after the last story, and its polish lands as one commit on the feature branch.

## Seams under test

- **The use case**, with fakes: catches a feature review that runs when nothing drained, re-reviews, or lands while red.
- **The end-to-end test**: catches a feature review that doesn't land, or lands in the wrong place.

## Notes

- The polisher's result gains an optional commit subject here ([ADR 0005](../../adr/0005-finding-categories-and-triage.md)). The feature review is the only place drain uses it.
