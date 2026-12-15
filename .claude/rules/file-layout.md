---
paths:
  - "src/**"
  - "test/**"
---

# File layout

Files are laid out by concept ([ADR 0009](../../docs/adr/0009-a-folder-per-concept.md)). [test/file-layout/](../../test/file-layout/) checks rules 2, 3 and 5 in CI. Rule 4 is checked in review.

1. **A folder per concept.** In a layer, each entity, value object, policy, use case, contract, adapter and command gets a folder named for it.
   - The folder holds the concept's main file, which has the same name, and that file's test.
   - Grouping folders hold concept folders: `src/application/contracts/` and `test/contracts/`. A new grouping folder goes in the check too.
   - In `test/`, each test tool, and the tests of one thing, get a folder.
2. **One export per file.** Name the file in kebab-case for what it exports.
   - Use no export lists, no `export *`, no barrel files and no default exports.
   - Keep an unexported helper in the file that uses it until a second file needs it.
   - A file may export nothing, as `src/main.ts` and setup files do.
3. **Kind folders.** Put a concept's other files in a folder for their kind, inside the concept's folder:
   - `types/`: types
   - `constants/`: constant values
   - `utils/`: helper functions
   - `config/`: setup and settings files
   - `fakes/`: a contract's in-memory fake
   - `fixtures/`: test data files
   - `prompts/`: an agent's prompt templates, in Markdown

   Kind folders hold only files. A new kind goes in this list and in the check, in the same change. A concept named like a kind, such as **Config** in `src/domain/config/`, is told apart by its main file, `config.ts`.

4. **As local as possible.** Put a file in the nearest concept folder that holds all its users.
   - When a second concept in the same layer needs it, move it up to the layer's own kind folder, such as `src/application/types/` or `test/utils/`.
   - Never move it into another layer. An outer layer imports it where it lives.
5. **No loose files.** Layer folders, grouping folders and `test/` hold only folders. `src/main.ts` is the one file outside a folder.

```text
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
