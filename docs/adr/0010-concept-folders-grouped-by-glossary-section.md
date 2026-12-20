---
status: accepted
---

# Concept folders grouped by glossary section

[ADR 0009](0009-a-folder-per-concept.md) gave every concept a folder. That worked inside a concept, but it didn't scale to a whole layer. By the end of the walking skeleton's sixteenth story:

- **The domain was flat.** `src/domain/` held 49 concept folders side by side, plus `types/` and `utils/`. About 20 were decision functions, about 25 were data types, 1 was the event union and 3 were agents' results.
- **Functions sat apart from their types.** A function that builds or decides about a concept had a folder of its own beside that concept's folder: `failure-fingerprint-of/` beside `failure-fingerprint/`, `squash-commit-for/` beside `squash-commit/`, and five `*-findings/` folders beside `finding/`.
- **Kind files left their concepts.** ADR 0009 moved a file up to the layer's kind folder once a second concept needed it. About 10 kind files were imported by other concepts, and `src/domain/types/` became a mix of unrelated types.
- **Steps hid in `utils/`.** `src/application/drain-feature/utils/` held four steps the glossary names: the fix loop, the review round, the polish and the feature review.
- **Some files grew too big.** `drain-feature.ts` reached 817 lines and its test 5,667. `sandcastle-agent-runner.ts` reached 1,148 lines with 36 utils, and its contract suite 4,421.

From stage 4, drain's agents write drain by copying the patterns they find, so the layout has to show where every file goes. This ADR replaces ADR 0009 before stage 3. The domain moves with it, and the application and infrastructure follow.

## Decision

These parts of ADR 0009 still hold:

- **No barrels.** There are no export lists, no `export *`, no barrel files and no default exports.
- **Kind folders hold only files.** The kinds are `types/`, `constants/`, `utils/`, `config/`, `fakes/`, `fixtures/` and `prompts/`.
- **No loose files.** Layer folders, grouping folders and `test/` hold only folders. `src/main.ts` is the one file outside a folder.
- **Contracts, not ports.** Each contract lives in `src/application/contracts/<contract>/`, with its fake in `fakes/` and its shared suite in `test/contracts/<contract>/`.

What changes:

1. **The domain is grouped by GLOSSARY.md section.** `src/domain/` holds only `work/`, `drains/`, `agents/`, `checks/`, `review/`, `delivery/` and `accounting/`, and each group holds concept folders.
   - A term's glossary section decides its group. A concept with no term goes with the concept it is part of.
   - A new glossary section means a new group, and a change to the check.
   - Application and infrastructure stay flat. Revisit that when stage 4 adds a second use case.
2. **Functions fold into the concept they build or decide about.** A concept folder holds its main file, named for the folder, plus those functions. Each is a top-level file with its own test, such as `failure-fingerprint-of.ts` in `failure-fingerprint/`. `utils/` holds only helpers used inside its own folder.
3. **One export per file, strictly.** Name the file in kebab-case for what it exports. There are no exceptions, not even for a type and its list of values.
4. **A kind file stays with its concept.** A type or constant lives in the folder of the concept it describes, and other concepts import it from there. A layer's kind folders hold only what describes no single concept, so `src/domain/types/` and `src/domain/utils/` dissolve into concepts.
5. **Big files split.** `cli.ts`, `cli.test.ts` and `end-to-end.test.ts` stay as they are.
6. **A use case's steps are concepts.** Each step a use case is built from gets a folder beside it in `src/application/`, and its own test through the fake sandbox. `drain-feature.test.ts` keeps the drain loop, skipping, statuses, delivery and the drain summary.
7. **The agent runner splits by agent** into `implementer-call/`, `fixer-call/`, `lens-call/` and `polisher-call/`, beside `sandcastle-agent-runner/`. Each holds its agent's prompt, templates, tag, schema and result mapping.
   - The lens copies stay in the runner, so the dependency runs one way: the runner imports the slices, and the slices never import the runner.
   - What the slices share becomes two concepts: `filled-template/` and `tagged-result/`.

A test in `test/file-layout/` checks these in CI:

- the export rules
- that kind folders hold only files, and that there are no loose files
- that `src/domain/` holds only the seven groups
- that every folder under `src/`, other than a layer, group or kind folder, holds its main file

Review checks the rest: whether a file sits with the concept it describes, and whether a file in a concept folder is a function folded in or a stray helper.

## Considered options

- **Grouping by DDD kind**, such as entities, value objects and policies: rejected. It says what a file is, not what it's about, and its groups come out uneven.
- **A type and its value list in one file**: rejected, to keep one export per file.
- **Moving shared types up to a layer's `types/`**, as ADR 0009 did: rejected, because that folder becomes a grab bag.
- **A CI check of what counts as a folded function**: deferred, because a script can't tell one from a stray helper.
