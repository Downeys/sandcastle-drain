---
title: Read a feature's local stories
status: drained
dependencies: []
---

drain's first tracker is local stories: Markdown files with frontmatter in `docs/features/<feature>/` ([ADR 0001](../../adr/0001-rewrite-as-a-cli-on-sandcastle.md)). This story parses them at the edge into Domain types, orders them by their dependencies, and gives `drain run <feature>` its first behaviour: it checks the feature and lists the stories it would drain. This feature's own stories are the format's first example.

## Acceptance criteria

- A feature is a folder, `docs/features/<feature>/`, whose name is the feature's slug. Its `feature.md` has a frontmatter `title`, and its body is the feature's description.
- A story is a file in that folder named `NN-<slug>.md`. Its id is the slug, and the number sets reading order. Its frontmatter holds:
  - `title`
  - `status`: `draft`, `ready`, `in-progress`, `drained` or `needs-human`
  - `dependencies`: the ids of the stories in the same feature that must be drained first, which may be none
- A story's body is its text, and its acceptance criteria are the list items under its `## Acceptance criteria` heading.
- Stories are ordered so that each comes after its dependencies, with ties broken by number.
- `drain run <feature>` stops before doing anything else, names the file and the reason, and exits non-zero when:
  - the feature's folder or its `feature.md` is missing
  - a frontmatter is missing or invalid, or a status is unknown
  - two stories share an id or a number
  - a dependency names no story in the feature
  - the dependencies form a cycle
  - a story has no acceptance criteria
- For a valid feature, `drain run <feature>` prints the ready stories in the order it would drain them, and exits 0. Story 03 replaces this with draining them.
- The README's "In your repo" section documents the format.
- A test reads this repo's own `docs/features/walking-skeleton/` without an error.

## Seams under test

- **Domain: ordering stories by their dependencies**, as unit tests: catches ordering, tie-break and cycle mistakes; misses file parsing.
- **The `Tracker` port's contract suite** in `test/contracts/`, run against its fake and against `LocalTracker` on files in a temp folder: catches parsing mistakes at the edge and the errors they should raise, and keeps the fake true to the adapter; misses the command line.
- **`drain run` as a process**, in a temp repo: catches argument parsing, the wiring in `src/main.ts`, exit codes and messages; misses the parsing details, which the contract suite covers.

## Notes

- zod 4 and a YAML parser become runtime dependencies here. Each commit that adds one says why ([TypeScript rules](../../../.claude/rules/typescript.md)).
- [GLOSSARY.md](../../../GLOSSARY.md) defines the story states: draft, ready, in progress, drained and needs human.
- drain starts writing statuses back in story 07. Until then, it only reads them.
