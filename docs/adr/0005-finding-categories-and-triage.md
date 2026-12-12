---
status: accepted
---

# Findings are triaged by category, in code

Reviewing agents over-flag, and they rate severity inconsistently: one lens's blocker is another's nit. What matters is what should happen to a finding, and that follows from what kind of problem it is. Convention and security findings are worth fixing nearly every time. Accessibility and performance findings often need a person's judgement instead.

## Decision

- **Lenses** are a configured list. The defaults are:
  - completeness, against the acceptance criteria
  - conventions
  - security
  - UI/UX, which applies only when the changed files match the repo's UI globs

  Each lens has its own prompt (which can be overridden), model and effort. Lenses are read-only: their settings deny the editing tools.
- **Every finding cites evidence:** quoted code with its file and lines, check output, or the acceptance criterion it fails. A finding without evidence is dropped.
- **Triage routes each finding by its category.** Triage is code, not an agent.

  | Route | Categories |
  |---|---|
  | To the polisher | acceptance gap, defect, security, convention, test gap |
  | To the polisher if inside the story's changes, otherwise deferred | design |
  | Deferred to a person | accessibility, performance |
  | Dropped | suggestion |

- **The polisher:**
  - starts fresh
  - may refactor within the story's changes, but never adds scope
  - answers each routed finding with a disposition: `fixed`, or `declined` with a reason
- **Deferred and declined findings** go into the feature's pull request description, so a person decides. In `branch` mode they go into the drain's summary instead.

Results are structured:
- A finding is `{id, lens, category, summary, file, lines, evidence: {source, quote}, suggestedFix}`.
- A lens returns `{findings, previous: [{id, resolved}]}`.
- The polisher returns `{dispositions: [{findingId, outcome, reason}]}`.

## Considered options

- **Severity levels (blocker, major, nit):** rejected. Lenses disagree about severity, and a severity doesn't say what to do.
- **An agent doing triage:** rejected. Routing by category in code behaves the same on every run, costs nothing, and can be unit tested.
