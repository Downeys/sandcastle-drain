import { expect, test } from "vitest";
import { matchesGlob } from "./matches-glob.ts";

test.each([
  ["a file in the folder", "src/ui/**", "src/ui/button.tsx"],
  ["a file deeper in the folder", "src/ui/**", "src/ui/forms/field.tsx"],
  ["a file at the root", "*.css", "site.css"],
  ["a file in any folder", "**/*.css", "styles/themes/dark.css"],
  ["a file at the root, for no folders", "**/*.css", "site.css"],
  ["one folder for *", "src/*/view.ts", "src/users/view.ts"],
  ["no folders between", "src/**/view.ts", "src/view.ts"],
  ["several folders between", "src/**/view.ts", "src/users/admin/view.ts"],
  ["one character for ?", "page?.html", "page1.html"],
  ["one of the braces' choices", "*.{css,scss}", "site.scss"],
  ["a choice of folders", "{web,app}/**", "app/main.ts"],
  ["a path as it is", "src/ui.ts", "src/ui.ts"],
  [
    "a path with characters a regular expression would read",
    "a+b/(c)$.ts",
    "a+b/(c)$.ts",
  ],
  ["any path for **", "**", "docs/notes/a.md"],
])("matches %s: %s and %s", (_, glob, file) => {
  expect(matchesGlob(file, glob)).toBe(true);
});

test.each([
  ["a folder that only starts the same", "src/ui/**", "src/uikit/button.tsx"],
  ["the folder further down", "src/ui/**", "lib/src/ui/button.tsx"],
  ["a file in a folder, for * at the root", "*.css", "styles/site.css"],
  ["two folders, for *", "src/*/view.ts", "src/users/admin/view.ts"],
  ["two characters, for ?", "page?.html", "page10.html"],
  ["a folder's slash, for ?", "src?ui.ts", "src/ui.ts"],
  ["no choice of the braces'", "*.{css,scss}", "site.sass"],
  ["any character, for a dot", "src/ui.ts", "src/ui-ts"],
  ["a path that only starts the same", "src/ui.ts", "src/ui.tsx"],
])("doesn't match %s: %s and %s", (_, glob, file) => {
  expect(matchesGlob(file, glob)).toBe(false);
});
