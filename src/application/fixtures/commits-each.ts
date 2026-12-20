import type { FakeGit } from "../contracts/git/fakes/fake-git.ts";

/**
 * Commits a file on the ledger story's branch each time it's called, as
 * each agent call of the ledger's sandbox runs: `ledger.txt` for the first,
 * then `polished.txt` with the call's number.
 */
export function commitsEach(git: FakeGit): () => void {
  let calls = 0;
  return () => {
    calls += 1;
    git.commit(
      "story/accounting/ledger",
      calls === 1 ? { "ledger.txt": "1\n" } : { "polished.txt": `${calls}\n` },
    );
  };
}
