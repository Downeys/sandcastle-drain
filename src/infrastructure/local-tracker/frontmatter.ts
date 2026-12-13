import { parse } from "yaml";

export type Frontmatter =
  | { readonly kind: "parsed"; readonly fields: unknown; readonly body: string }
  | { readonly kind: "invalid"; readonly reason: string };

/** Splits a Markdown file into the YAML between its `---` lines and its body. */
export function frontmatter(text: string): Frontmatter {
  const lines = text.split("\n");
  if (lines[0] !== "---") {
    return { kind: "invalid", reason: "has no frontmatter" };
  }
  const end = lines.indexOf("---", 1);
  if (end === -1) {
    return { kind: "invalid", reason: "has no frontmatter" };
  }
  return {
    kind: "parsed",
    fields: parse(lines.slice(1, end).join("\n")),
    body: lines
      .slice(end + 1)
      .join("\n")
      .trim(),
  };
}
