---
title: Sign drain's own commits, and none that sandcastle brings back
status: ready
dependencies: []
---

sandcastle brings an agent's commits to the host with `git am`, which honours `commit.gpgSign`. For a user who signs commits, every commit sandcastle brings back would be signed on the host, and a key with a passphrase could ask for it in the middle of a drain, once for each commit. Those commits stay on local story branches and are squashed, so they needn't be signed. drain's own squash and merge commits are what land on the feature branch, and they follow the user's git config ([ADR 0006](../../adr/0006-feature-branches-and-delivery-modes.md)).

## Acceptance criteria

- drain adds `commit.gpgSign=false` to its own environment through `GIT_CONFIG_*`, beside `am.keepcr=true` and after any entries already there. So `git am`, and every other git command that sandcastle starts on the host, signs nothing.
- drain reads the user's `commit.gpgSign` once, at startup, before it adds its own entries. A `GIT_CONFIG_*` entry already in the user's environment counts as their config.
- drain's squash commits, and its merges of `main` into the feature branch, are signed when that setting is true, with the user's own signing settings, as they are today.
- In the git contract's suite, for a user whose git config signs commits:
  - the commits that sandcastle brings back to a story branch aren't signed
  - the story's squash commit is signed
  - the merge of `main` into the feature branch is signed

## Seams under test

- **The git contract's suite**, with the SSH signing key that its signing tests already make: catches a synced commit that's signed, and a squash or merge commit that isn't.
- **`gitConfigEntries`**, as unit tests: catches an entry that goes before the user's own.

## Notes

- `HostGit` asks git for `commit.gpgSign` before every squash and merge ([host-git.ts](../../../src/infrastructure/host-git/host-git.ts)). Once drain's own entry is in its environment, git would always answer `false`, so the user's value has to be read first and handed in.
- `git commit-tree` ignores `commit.gpgSign` and gets `-S` from drain when the user signs (walking skeleton story 04). `user.signingKey` and `gpg.format` still come from the user's config, which drain doesn't touch.
- A story that needs a human keeps its branch, with its unsigned commits. It's local, and nothing pushes it.
- This story touches only the host's git, so it needs no Docker.
- The first real drains run on a host that doesn't sign commits, so only the git contract's suite exercises this, on every system in CI.
