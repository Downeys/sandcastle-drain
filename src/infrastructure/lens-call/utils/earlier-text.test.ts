import { expect, test } from "vitest";
import type { EarlierFinding } from "../../../domain/review/earlier-finding/earlier-finding.ts";
import { earlierText } from "./earlier-text.ts";

/** The security lens's finding the polisher fixed in the previous round. */
const FIXED: EarlierFinding = {
  finding: {
    id: "security-1",
    lens: "security",
    category: "security",
    summary: "The ledger's path comes from the story's id unchecked.",
    file: "src/ledger.ts",
    lines: "12-18",
    evidence: { source: "code", quote: "path.join(root, story.id)" },
    suggestedFix: "Check the id.",
  },
  disposition: {
    findingId: "security-1",
    outcome: "fixed",
    reason: "The id is checked against the story id pattern.",
  },
};

/** Its finding the polisher declined. */
const DECLINED: EarlierFinding = {
  finding: {
    id: "security-2",
    lens: "security",
    category: "test gap",
    summary: "Nothing tests a story id with a slash.",
    suggestedFix: "",
  },
  disposition: {
    findingId: "security-2",
    outcome: "declined",
    reason: "The story's ids have no slashes.",
  },
};

test("tells a lens with no earlier findings that its result's `earlier` stays empty", () => {
  expect(earlierText([])).toBe("`earlier` stays empty.");
});

test("tells a lens each of its earlier findings, with what the polisher did, and to answer each once in its result's `earlier`", () => {
  expect(earlierText([FIXED, DECLINED]))
    .toBe(`The previous review round sent these findings of yours to the polisher. Answer each exactly once in \`earlier\`, by its id: \`resolved\` is true when the code now resolves it, and false when it doesn't. Don't report them again among \`findings\`.

<finding id="security-1">
The security lens found a security problem: The ledger's path comes from the story's id unchecked.

It's about \`src/ledger.ts:12-18\`.

Its evidence, quoted from code:

<evidence>
path.join(root, story.id)
</evidence>

The lens suggests: Check the id.
</finding>

The polisher fixed it: The id is checked against the story id pattern.

<finding id="security-2">
The security lens found a test gap: Nothing tests a story id with a slash.
</finding>

The polisher declined it: The story's ids have no slashes.`);
});
