---
paths:
  - "src/**"
  - "test/**"
---

# Tests

Tests prove behaviour through each layer's public interface.

- **Domain**: plain unit tests of the entities and policies.
- **Application**: use-case tests that substitute a fake for every contract.
  - A fake is a small in-memory implementation in its contract's `fakes/` folder, such as `src/application/contracts/tracker/fakes/`.
  - Hand in fakes for our own code; mock libraries only at the edge.
- **Contract tests**: each contract has one shared suite in `test/contracts/<contract>/`. The suite runs there against the contract's fake and against every real adapter, so the fakes stay true to the adapters. The suites live outside `src/` because they import vitest.
- **End-to-end**: one test drains a small feature in a scratch repo through real sandcastle.
  - A stub `claude` replays a script of stream events and commits.
  - The stub is the only `claude` a test reaches. Model calls happen in real drains and spikes.
- `npm test` runs every test with a temp `HOME` and without the host's git config ([test/config/isolate-host.ts](../../test/config/isolate-host.ts)). A test that needs a sandbox uses the stub `claude` in `test/stub-claude/` and the test sandbox provider in `test/test-sandbox-provider/`, so it needs no Docker.
- A passing run prints the test reporter's output and nothing else.
- **CI** runs every test on Windows, macOS and Linux, except tests that need Docker, which run on Linux only. GitHub's Windows runners can't run Linux containers, and its macOS runners have no Docker.
  - Name a test file that needs Docker `*.docker.test.ts`. `npm test` leaves those files out, and `npm run test:docker` runs only them.
