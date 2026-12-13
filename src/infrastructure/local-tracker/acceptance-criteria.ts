const HEADING = /^##\s+acceptance criteria\s*$/i;

/** The list items under a story's `## Acceptance criteria` heading. */
export function acceptanceCriteria(body: string): string[] {
  const lines = body.split("\n");
  const start = lines.findIndex((line) => HEADING.test(line));
  if (start === -1) return [];
  const criteria: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("## ")) break;
    if (line.startsWith("- ")) criteria.push(line.slice(2).trim());
  }
  return criteria;
}
