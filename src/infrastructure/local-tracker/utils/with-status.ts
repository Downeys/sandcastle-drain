import { isScalar, parseDocument } from "yaml";
import { STORY_STATUSES } from "../../../domain/work/story/constants/story-statuses.ts";
import type { StoryStatus } from "../../../domain/work/story/types/story-status.ts";
import { FRONTMATTER_FENCE } from "../constants/frontmatter-fence.ts";
import { frontmatter } from "./frontmatter.ts";

/**
 * A story file's text with its status moved from `from` to `to`, or why it
 * can't be. Only the status's value changes: its quotes and comment, the
 * other keys, the line endings and any byte order mark stay as they were,
 * byte for byte.
 */
export function withStatus(
  text: string,
  from: StoryStatus,
  to: StoryStatus,
):
  | { readonly kind: "set"; readonly text: string }
  | { readonly kind: "changed"; readonly status: StoryStatus }
  | { readonly kind: "unwritable"; readonly reason: string } {
  const checked = frontmatter(text);
  if (checked.kind === "invalid") {
    return { kind: "unwritable", reason: checked.reason };
  }
  const yaml = yamlOf(text);
  // YAML 1.2's core schema, as the story was read with.
  const document = parseDocument(text.slice(yaml.start, yaml.end), {
    schema: "core",
  });
  const status: unknown = Reflect.get(Object(document.toJS()), "status");
  if (status === undefined) {
    return { kind: "unwritable", reason: "has no status" };
  }
  if (!isStoryStatus(status)) {
    return {
      kind: "unwritable",
      reason: `status ${JSON.stringify(status)} isn't one of ${STORY_STATUSES.join(", ")}`,
    };
  }
  if (status !== from) return { kind: "changed", status };

  const node = document.get("status", true);
  if (!isScalar(node) || !node.range) {
    return {
      kind: "unwritable",
      reason: "its status is an alias, which drain can't change",
    };
  }
  const start = yaml.start + node.range[0];
  const end = yaml.start + node.range[1];
  // The value as written, such as `"ready"` with its quotes.
  const written = text.slice(start, end);
  if (!written.includes(from)) {
    return {
      kind: "unwritable",
      reason: `its status is written as ${written}, which drain can't change`,
    };
  }
  return {
    kind: "set",
    text: `${text.slice(0, start)}${written.replace(from, to)}${text.slice(end)}`,
  };
}

/**
 * Where the YAML between a file's `---` lines starts and ends in its text.
 * The file must have both lines, as `frontmatter()` checks.
 */
function yamlOf(text: string): {
  readonly start: number;
  readonly end: number;
} {
  let start: number | undefined;
  let offset = 0;
  for (const line of text.split("\n")) {
    const next = offset + line.length + 1;
    if (FRONTMATTER_FENCE.test(line.replace(/^﻿/, "").replace(/\r$/, ""))) {
      if (start !== undefined) return { start, end: offset };
      start = next;
    }
    offset = next;
  }
  throw new Error("A story's frontmatter has no --- line to end it.");
}

function isStoryStatus(value: unknown): value is StoryStatus {
  return STORY_STATUSES.some((status) => status === value);
}
