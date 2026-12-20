import type * as z from "zod";
import type { ReportedFinding } from "../../../domain/review/finding/types/reported-finding.ts";
import { identifiedFindings } from "../../../domain/review/finding/identified-findings.ts";
import type { Lens } from "../../../domain/agents/lens/lens.ts";
import type { LensResult } from "../../../domain/agents/lens-result/lens-result.ts";
import type { LENS_RESULT_SCHEMA } from "../constants/lens-result-schema.ts";

/**
 * A lens's result as drain keeps it: each finding with drain's id and the
 * lens that ran, numbered on from `from`, the number of the lens's first
 * finding in its round, and its file as a POSIX path from the
 * repo's root, whether the agent gave it from the root, from its lens copy
 * or with `\`. What the agent left out, or gave as null, is missing.
 */
export function lensResultFrom(
  lens: Lens,
  reported: z.output<typeof LENS_RESULT_SCHEMA>,
  copy: string,
  { from }: { readonly from: number },
): LensResult {
  const findings = reported.findings.map(
    ({ file, lines, evidence, suggestedFix, ...rest }): ReportedFinding => ({
      ...rest,
      ...(file === null || file === undefined
        ? {}
        : { file: repoPath(file, copy) }),
      ...(lines === null || lines === undefined
        ? {}
        : { lines: String(lines) }),
      ...(evidence === null || evidence === undefined ? {} : { evidence }),
      suggestedFix: suggestedFix ?? "",
    }),
  );
  return {
    findings: identifiedFindings(lens, findings, { from }),
    previous: reported.previous,
  };
}

/** A file's path from the repo's root, with `/`. */
function repoPath(file: string, copy: string): string {
  const posix = file.replaceAll("\\", "/");
  const prefix = `${copy.replaceAll("\\", "/").replace(/\/+$/u, "")}/`;
  const relative = posix.startsWith(prefix)
    ? posix.slice(prefix.length)
    : posix;
  return relative.replace(/^(?:\.\/)+/u, "");
}
