import { singleQuoted } from "../../utils/single-quoted.ts";
import { COMPACT_INSTRUCTIONS } from "./compact-instructions.ts";

/**
 * The `PreCompact` hook's command (ADR 0007). Claude Code runs it before each
 * compaction, and its output becomes the summary's instructions. It needs no
 * file in the sandbox.
 */
export const PRE_COMPACT_HOOK = `printf '%s\\n' ${singleQuoted(COMPACT_INSTRUCTIONS)}`;
