import { expect, test } from "vitest";
import type { Lens } from "../lens/lens.ts";
import { lensesThatApply } from "./lenses-that-apply.ts";

const ALL: readonly Lens[] = [
  "completeness",
  "conventions",
  "security",
  "ui-ux",
];

test("every lens but UI/UX applies when the config names no UI globs", () => {
  expect(
    lensesThatApply(ALL, { changedFiles: ["src/ui/button.tsx"], uiFiles: [] }),
  ).toEqual({
    applying: ["completeness", "conventions", "security"],
    notApplicable: [{ lens: "ui-ux", because: "no-ui-globs" }],
  });
});

test("UI/UX doesn't apply when no changed file matches the UI globs", () => {
  expect(
    lensesThatApply(ALL, {
      changedFiles: ["src/ledger.ts", "README.md"],
      uiFiles: ["src/ui/**", "**/*.css"],
    }),
  ).toEqual({
    applying: ["completeness", "conventions", "security"],
    notApplicable: [{ lens: "ui-ux", because: "no-ui-file-changed" }],
  });
});

test("UI/UX applies when one changed file matches one of the UI globs", () => {
  expect(
    lensesThatApply(ALL, {
      changedFiles: ["src/ledger.ts", "styles/site.css"],
      uiFiles: ["src/ui/**", "**/*.css"],
    }),
  ).toEqual({ applying: ALL, notApplicable: [] });
});

test("keeps the config's order of lenses", () => {
  expect(
    lensesThatApply(["ui-ux", "security", "completeness"], {
      changedFiles: ["src/ui/button.tsx"],
      uiFiles: ["src/ui/**"],
    }),
  ).toEqual({
    applying: ["ui-ux", "security", "completeness"],
    notApplicable: [],
  });
});

test("says nothing of UI/UX when the config doesn't list it", () => {
  expect(
    lensesThatApply(["security"], { changedFiles: ["a.ts"], uiFiles: [] }),
  ).toEqual({ applying: ["security"], notApplicable: [] });
});

test("applies no lens when the config lists only UI/UX, and no UI file changed", () => {
  expect(
    lensesThatApply(["ui-ux"], {
      changedFiles: ["src/ledger.ts"],
      uiFiles: ["src/ui/**"],
    }),
  ).toEqual({
    applying: [],
    notApplicable: [{ lens: "ui-ux", because: "no-ui-file-changed" }],
  });
});
