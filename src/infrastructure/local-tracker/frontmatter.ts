import { parse, YAMLParseError } from "yaml";

export type Frontmatter =
  | { readonly kind: "parsed"; readonly fields: unknown; readonly body: string }
  | { readonly kind: "invalid"; readonly reason: string };

const FENCE = /^---[ \t]*$/;

/**
 * Splits a Markdown file into the YAML between its `---` lines and its body.
 * A checkout on Windows can have CRLF line endings, and an editor can add a
 * byte order mark. The body comes back with LF line endings.
 */
export function frontmatter(text: string): Frontmatter {
  const lines = text.replace(/^﻿/, "").replaceAll("\r\n", "\n").split("\n");
  if (!FENCE.test(lines[0] ?? "")) {
    return {
      kind: "invalid",
      reason: "has no frontmatter, which starts with a --- line",
    };
  }
  const end = lines.findIndex((line, index) => index > 0 && FENCE.test(line));
  if (end === -1) {
    return {
      kind: "invalid",
      reason: "has no --- line to end its frontmatter",
    };
  }

  let fields: unknown;
  try {
    // YAML 1.2's core schema, so `status: no` stays text.
    fields = parse(lines.slice(1, end).join("\n"), { schema: "core" });
  } catch (error) {
    if (!(error instanceof YAMLParseError)) throw error;
    return { kind: "invalid", reason: yamlProblem(error) };
  }
  return {
    kind: "parsed",
    fields,
    body: lines
      .slice(end + 1)
      .join("\n")
      .trim(),
  };
}

/** yaml's first line, without its position, at the line of the file. */
function yamlProblem(error: YAMLParseError): string {
  const [summary = error.message] = error.message.split("\n");
  const what = summary.replace(/ at line \d+, column \d+:?$/, "");
  // The frontmatter starts on the file's second line.
  const line = (error.linePos?.[0].line ?? 0) + 1;
  return `its frontmatter isn't valid YAML at line ${line}: ${what}`;
}
