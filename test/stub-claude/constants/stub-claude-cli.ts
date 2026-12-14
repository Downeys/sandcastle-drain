import path from "node:path";

/** The stub's own command line, run by Node without a build. */
export const STUB_CLAUDE_CLI = path.join(import.meta.dirname, "..", "cli.ts");
