import * as z from "zod";
import type { TaggedResult } from "../types/tagged-result.ts";

/** A JSON body in one code fence, with or without `json` after its backticks. */
const FENCED = /^```(?:json)?[^\S\n]*\n(?<body>[\s\S]*?)\n\s*```$/;

/**
 * Reads a structured result from an agent's output as sandcastle's
 * `Output.object` does (ADR 0004): the last complete `<tag>…</tag>` block,
 * one code fence unwrapped, `JSON.parse`, then the schema.
 */
export function parseTagged<T>(
  output: string,
  tag: string,
  schema: z.ZodType<T>,
): TaggedResult<T> {
  const block = lastBlock(output, tag);
  if (block === undefined) return { kind: "missing" };
  const text = block.trim();
  const body = FENCED.exec(text)?.groups?.["body"] ?? text;

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch (error) {
    return {
      kind: "invalid-json",
      detail: error instanceof Error ? error.message : String(error),
      block,
    };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return {
      kind: "fails-schema",
      detail: z.prettifyError(parsed.error),
      block,
    };
  }
  return { kind: "ok", value: parsed.data };
}

/**
 * What's between the last closing tag and the opening tag nearest before it,
 * so a mention of the tag earlier in the output doesn't count.
 */
function lastBlock(output: string, tag: string): string | undefined {
  const open = `<${tag}>`;
  const end = output.lastIndexOf(`</${tag}>`);
  if (end === -1) return undefined;
  const start = output.lastIndexOf(open, end);
  if (start === -1) return undefined;
  return output.slice(start + open.length, end);
}
