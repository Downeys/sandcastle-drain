---
paths:
  - "src/**"
---

# Layers

drain's code is an onion ([ADR 0002](../../docs/adr/0002-onion-layers-and-composition-root.md)). Every file under `src/` belongs to one layer and imports only inward:

| Layer            | Folder                | Imports                                           |
| ---------------- | --------------------- | ------------------------------------------------- |
| Domain           | `src/domain/`         | only `src/domain/`                                |
| Application      | `src/application/`    | Domain                                            |
| Infrastructure   | `src/infrastructure/` | Application, Domain, any library                  |
| Presentation     | `src/presentation/`   | Application, terminal libraries such as commander |
| Composition root | `src/main.ts`         | everything                                        |

Inside a layer, each concept gets a folder ([file-layout.md](file-layout.md)).

- **Domain** is pure: entities, value objects, domain events, and the policies as functions of that data.
- **Application** holds a folder per use case and per step it is built from, and the contracts those use cases need.
  - Name a contract for the need, in glossary terms (`StoryRunRepository`, `AgentRunner`).
  - A repository serves one aggregate root. A gateway wraps a capability that has no entity behind it.
  - Application also exports the events and results that Presentation renders, so Presentation imports Application alone.
- **Infrastructure** holds the adapters.
  - Each adapter implements one contract and is named for its technology (`SandcastleAgentRunner`, `LocalTracker`).
  - External data enters here and is parsed into Domain types before it goes any further.
  - An adapter's agent slices, and what they share, are concepts beside it, such as `implementer-call/` and `filled-template/` beside `sandcastle-agent-runner/`. A slice says what to send its agent and how to read the reply. The adapter imports the slices, and they never import it.
- **Presentation** parses arguments, calls one use case, and renders the events it emits.
- **`src/main.ts`** builds every adapter and passes each one to the use cases. All wiring lives here.
- **Test files** (`*.test.ts`) import inward like the code they test, and may also import vitest, the fakes and the fixtures.

Use cases call contracts with plain `await`. Domain events report what happened. The ledger, the progress display and the logs subscribe to them, and the core continues without waiting on any subscriber.
