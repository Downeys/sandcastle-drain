---
status: superseded by ADR-0010
---

# A folder per concept, one export per file

From stage 4, drain's agents write most of drain's code, and they copy the patterns they find. Flat layer folders don't say where a new helper, type or constant goes, so each one would land wherever its author happened to be working. This layout gives every file one place, and it was set while there were few files to move.

## Decision

- **A folder per concept.** In each layer, every entity, value object, policy, use case, contract, adapter and command has a folder named for it. The folder holds the concept's main file, which has the same name, and that file's test. `test/` follows the same rules: each test tool, and the tests of one thing, get a folder.
- **One export per file**, and the file is named for it in kebab-case. There are no export lists, no `export *`, no barrel files and no default exports. An unexported helper stays in the file that uses it until a second file needs it.
- **Kind folders.** A concept's other files go in a folder for their kind, inside the concept's folder: `types/`, `constants/`, `utils/`, `config/`, `fakes/`, `fixtures/` or `prompts/`, which holds an agent's prompt templates in Markdown. Kind folders hold only files.
- **As local as possible.** A file lives in the nearest concept folder that holds all its users. When a second concept in the same layer needs it, it moves up to the layer's own kind folder, such as `src/application/types/`. It never moves into another layer.
- **No loose files.** The layer folders, the grouping folders (`src/application/contracts/` and `test/contracts/`) and `test/` hold only folders. `src/main.ts` is the one file outside a folder.
- **Contracts, not ports.** What a use case needs from outside is a contract ([ADR 0002](0002-onion-layers-and-composition-root.md)). Each one lives in `src/application/contracts/<contract>/`, with its fake in `fakes/`, and its shared suite in `test/contracts/<contract>/`. The code and the docs use the same word.

A test in `test/file-layout/` checks the export rules and the folder shapes in CI. Whether a file is as local as it could be is left to review.

## Considered options

- **Flat layer folders, with several exports to a file:** rejected. They are shorter today, but they don't tell an agent where a new file goes, and splitting them later touches every import.
- **Barrel `index.ts` files:** rejected. They hide where a thing lives, and they make import cycles easy to create.
- **A CI check that each kind file stays local:** deferred. dependency-cruiser can't express "used by only one concept", and a script of our own would need tests of its own. Review catches it for now.
