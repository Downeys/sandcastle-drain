/** A Markdown file's YAML fields and body, or why they can't be read. */
export type Frontmatter =
  | { readonly kind: "parsed"; readonly fields: unknown; readonly body: string }
  | { readonly kind: "invalid"; readonly reason: string };
