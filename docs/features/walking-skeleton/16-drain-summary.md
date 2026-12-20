---
title: Hand the feature over in branch mode with a drain summary
status: drained
dependencies: [feature-review, story-status]
---

In `branch` mode there's no pull request, so a person learns from the drain summary what landed and what's left for them. Deferred and declined findings go there instead of into a pull request's description ([ADR 0005](../../adr/0005-finding-categories-and-triage.md), [ADR 0008](../../adr/0008-token-ledger-and-experiment-labels.md)).

## Acceptance criteria

- Each drain writes its drain summary, `summary.md`, beside its ledger.
- The drain summary lists every story the drain considered, with its outcome: drained, needs a human with the reason, or skipped with why. When the feature review ran, it gives its outcome too: landed, nothing to land, or needs a human with the reason.
- It gives the time and tokens per story and step, from the ledger.
- It lists every deferred finding, and every declined finding with the polisher's reason, from the stories and the feature review, each with its file, lines and evidence.
- It links each agent call's transcript instead of copying it.
- The drain's last lines name the feature branch and the drain summary's path.
- drain exits 0 when the drain ran to its end, whatever its stories' outcomes, and non-zero when it stopped before its end.
- In the end-to-end test, the drain summary names the stories that drained, needed a human or were skipped, and holds the deferred and declined findings from the stub's lenses and polisher.

## Seams under test

- **Building the drain summary**, from story runs and ledger lines that fakes provide: catches a missing outcome, finding or total.
- **The end-to-end test**: catches a drain summary that's never written, or written somewhere else.

## Notes

- Since story 09, each `agent-call-ended` event and each ledger line carries its agent call's time, tokens, cost estimate and transcript. The transcript's path is relative to the drain's folder, where `summary.md` goes, so the summary can link it as it is.
- Since story 15, the feature review's outcome, and its deferred and declined findings, are in `DrainFeatureResult.finished.featureReview`, which is absent when it didn't run. It has no story-run state. Its ledger lines have `story: null`, and its transcripts are under `_feature-review/` in the drain's folder.
- Since story 14, a story can have several review rounds. A finding the polisher declined stays in its polisher step's `declined` list even when a later round's lens reports it resolved. That shows in the later review-round step's lens results, in `previous`, so the summary should read them before it lists the finding as left for a person.
