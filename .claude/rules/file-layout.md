---
paths:
  - "src/**"
  - "test/**"
---

# File layout

Files are laid out by concept ([ADR 0010](../../docs/adr/0010-concept-folders-grouped-by-glossary-section.md)). [test/file-layout/](../../test/file-layout/) checks rules 2, 3 and 5 in CI. From rule 1, it checks the domain's groups, and that each concept folder in `src/` holds its main file. The rest is checked in review.

1. **A folder per concept.** In a layer, each entity, value object, domain event, use case, contract, adapter and command gets a folder named for it.
   - The folder holds the concept's main file, which has the same name, and that file's test.
   - A function that builds a concept or decides about it folds into that concept's folder, as a top-level file with its own test. A policy with no type to fold into, such as `afterFullChecks`, gets a folder of its own.
   - The domain is grouped by GLOSSARY.md section. `src/domain/` holds only `work/`, `drains/`, `agents/`, `checks/`, `review/`, `delivery/` and `accounting/`.
     - A term's section decides its group. A concept with no term goes with the concept it is part of.
     - Application and infrastructure stay flat.
   - Grouping folders hold concept folders: the domain's groups, `src/application/contracts/` and `test/contracts/`. A new grouping folder goes in the check too, and so does a new glossary section.
   - In `test/`, each test tool, and the tests of one thing, get a folder.
2. **One export per file.** Name the file in kebab-case for what it exports.
   - Use no export lists, no `export *`, no barrel files and no default exports. There are no exceptions, not even for a type and its list of values.
   - Keep an unexported helper in the file that uses it until a second file needs it.
   - A file may export nothing, as `src/main.ts` and setup files do.
3. **Kind folders.** Put a concept's other files in a folder for their kind, inside the concept's folder:
   - `types/`: types
   - `constants/`: constant values
   - `utils/`: helper functions used only inside the folder that holds `utils/`
   - `config/`: setup and settings files
   - `fakes/`: a contract's in-memory fake
   - `fixtures/`: test data files, and `.ts` builders of test data
   - `prompts/`: an agent's prompt templates, in Markdown
   - `dockerfiles/`: the Dockerfiles of drain's sandbox images

   Kind folders hold only files. A new kind goes in this list and in the check, in the same change. A concept named like a kind, such as **Config** in `src/domain/work/config/`, is told apart by its main file, `config.ts`.

4. **A kind file stays with its concept.** Put a type or constant in the folder of the concept it describes. Other concepts import it from there.
   - A layer's own kind folders, such as `src/application/types/` or `test/utils/`, hold only what describes no single concept. Put such a file in the nearest of them that holds all its users.
   - Never move a file into another layer. An outer layer imports it where it lives.
5. **No loose files.** Layer folders, grouping folders and `test/` hold only folders. `src/main.ts` is the one file outside a folder.

```text
src/domain/work/                        the glossary's Work section
└── story/
    ├── story.ts                        Story
    ├── waiting-on.ts                   waitingOn, folded into Story
    ├── waiting-on.test.ts
    └── types/story-status.ts           StoryStatus, which other concepts import from here
src/application/
├── types/problem.ts                    Problem, used by the contract and the use case
├── contracts/tracker/
│   ├── tracker.ts                      Tracker
│   ├── types/feature-read.ts           FeatureRead
│   └── fakes/fake-tracker.ts           FakeTracker
└── drain-feature/
    ├── drain-feature.ts                drainFeature
    ├── drain-feature.test.ts
    └── types/drain-feature-result.ts   DrainFeatureResult
```
