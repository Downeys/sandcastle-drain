import { expect, test } from "vitest";
import { isGlob } from "./is-glob.ts";

test.each([
  ["a folder's files", "src/ui/**"],
  ["a file in any folder", "**/*.css"],
  ["one character", "page?.html"],
  ["a choice", "*.{css,scss}"],
  ["a path as it is", "src/ui.ts"],
])("reads %s: %s", (_, glob) => {
  expect(isGlob(glob)).toBe(true);
});

test.each([
  ["a blank glob", "  "],
  ["one from the filesystem's root", "/src/ui/**"],
  ["a negation", "!src/ui/**"],
  ["a character class", "src/[ab].ts"],
  ["an escape", String.raw`src/\*.ts`],
  ["braces in braces", "{a,{b,c}}.ts"],
  ["braces left open", "*.{css,scss"],
  ["a brace closed but never opened", "*.css}"],
])("refuses %s: %s", (_, glob) => {
  expect(isGlob(glob)).toBe(false);
});
