---
status: accepted
---

# Findings are triaged by category, in code

Reviewing agents over-flag, and they rate severity inconsistently: one lens's blocker is another's nit. What matters is what should happen to a finding, and that follows from what kind of problem it is. Convention and security findings are worth fixing nearly every time. Accessibility and performance findings often need a person's judgement instead.

## Decision

- **Lenses** are a configured list, `lenses` in `.sandcastle-drain/config.yaml`. Left out, it's these four, in this order:
  - completeness, against the acceptance criteria
  - conventions
  - security
  - UI/UX (`ui-ux`), which applies only when the changed files match the repo's UI globs

  Each lens has its own prompt (which can be overridden), model and effort. The list has at least one lens, each named once, from these four. A custom lens waits for prompt overrides.

- **The UI globs** are `ui` in the config, a list of globs. They have no default, so UI/UX applies only when `ui` is set and one of the story's changed files matches one of its globs.
  - A glob is matched against a file's whole path from the repo root, with `/` between folders. It supports `**`, `*`, `?` and `{a,b}` without nesting. So `*.css` matches only at the root, and `**/*.css` matches anywhere.
  - The config refuses anything else: `[`, `]`, a leading `!` or `/`, `\`, nested braces, or a blank glob.
  - The domain matches globs itself, because it can't import `node:path`.

- **Lenses are read-only.**
  - drain denies them the editing tools with `--disallowedTools`. sandcastle's `claudeCode()` refuses `permissions` in its settings, so the flag replaces the setting.
  - Bash can still write, so each lens works in its own lens copy, and nothing it writes reaches the story ([ADR 0004](0004-story-pipeline-and-loop-limits.md)).
- **Lenses don't run the checks.** drain gives every lens the output of the full checks from the latest fix loop, which a finding can cite as evidence. So a review round never builds anything.
- **Every finding cites evidence:** quoted code with its file and lines, check output, or the acceptance criterion it fails. In the feature review, a finding can cite the part of the feature's description it fails instead. A finding without evidence, or whose quote is blank, is dropped, with no result retry to ask for it.
- **Triage routes each finding by its category.** Triage is code, not an agent.

  | Route                                                             | Categories                                             |
  | ----------------------------------------------------------------- | ------------------------------------------------------ |
  | To the polisher                                                   | acceptance gap, defect, security, convention, test gap |
  | To the polisher if inside the story's changes, otherwise deferred | design                                                 |
  | Deferred to a person                                              | accessibility, performance                             |
  | Dropped                                                           | suggestion                                             |

  A design finding is inside the story's changes when its file is one of the files the story changed since it left the feature branch, in a re-review too. A design finding with no file is deferred.

  In the feature review ([ADR 0004](0004-story-pipeline-and-loop-limits.md)), the feature's changes since it left `main` take the story's place, here and as the bounds of the polisher's work.

- **The polisher:**
  - starts fresh
  - may refactor within the story's changes, but never adds scope
  - answers each routed finding with a disposition: `fixed`, or `declined` with a reason
  - must answer every routed finding exactly once. A result that misses a finding, answers one twice, or names an id that wasn't routed fails its schema, and gets a result retry that says which.
  - can't say it fixed a finding without a commit: a `fixed` disposition while no commit of its step reached the story branch makes the story need a human ([ADR 0004](0004-story-pipeline-and-loop-limits.md))
- **Deferred and declined findings** go into the feature's pull request description, so a person decides. In `branch` mode they go into the drain summary instead.
- **In a re-review** ([ADR 0004](0004-story-pipeline-and-loop-limits.md)), a lens is told its own findings that the previous round sent to the polisher, and answers each in `previous`: `resolved` is true when the code now resolves it.
  - A finding the polisher said it fixed, but its lens reports unresolved, is a reopened finding. It goes to the polisher again under its id, after the round's newly routed findings.
  - A finding the polisher declined isn't reopened, whatever its lens says. It stays with a person, and the drain summary leaves it out once its lens reports it resolved. So every finding still ends fixed, resolved or with a person.
  - Left for later: the polisher isn't told that a finding was reopened.
  - A declined finding stays in its polisher step's `declined` list. Its lens is told of it in the next review round alone, so the drain summary reads that round's `previous`, and leaves the finding out when its lens reports it `resolved: true`. When there's no next round, it stays.

Results are structured:

- A finding is `{id, lens, category, summary, file, lines, evidence: {source, quote}, suggestedFix}`. Its evidence's `source` is `code`, `check output`, `acceptance criterion` or `feature description`. A story's lenses are told of the first three, and the feature review's lenses of `code`, `check output` and `feature description`.
- A lens returns `{findings, previous: [{id, resolved}]}`.
  - drain gives each finding its `id`, `<lens>-<n>` numbered in the lens's order, and its `lens`, the lens that ran. A lens isn't asked for either, and drain ignores them if it sends them. So ids are unique in a story run, and the polisher's dispositions can name them.
  - A lens's ids carry on across review rounds. Its first finding in a round is numbered 1 more than every finding it returned in earlier rounds, deferred and dropped included. A reopened finding keeps its id and isn't counted again.
  - `previous` must answer each of the lens's earlier findings exactly once, and name no other id. In round 1 a lens has none, so `previous` is empty. A result that misses an earlier finding, answers one twice, or names an id that isn't one of its earlier findings fails its schema, and gets a result retry that says which, as the polisher's dispositions do.
  - A finding's `file`, `lines` and `evidence` may be missing or `null`, its `suggestedFix` is `""` when missing, and a missing `previous` is `[]`. So a finding that lacks evidence is dropped by triage, not by the schema.
  - drain makes a finding's `file` a path from the repo's root, with `/` between folders, even when the lens gives its lens copy's absolute path.
- The polisher returns `{dispositions: [{findingId, outcome, reason}], subject}`. The `subject` is optional, and only the feature review uses it, as the subject of its squash commit ([ADR 0006](0006-feature-branches-and-delivery-modes.md)).
  - A disposition's `outcome` is `fixed` or `declined`, and its `reason` isn't blank for either.
  - drain checks the coverage only once the result's types are right, so a result of the wrong shape is told about its shape first.

## Considered options

- **Severity levels (blocker, major, nit):** rejected. Lenses disagree about severity, and a severity doesn't say what to do.
- **An agent doing triage:** rejected. Routing by category in code behaves the same on every run, costs nothing, and can be unit tested.
