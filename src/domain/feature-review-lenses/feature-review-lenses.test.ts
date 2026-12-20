import { expect, test } from "vitest";
import type { Lens } from "../lens/lens.ts";
import { featureReviewLenses } from "./feature-review-lenses.ts";

const UI_UX_LEFT_OUT = { lens: "ui-ux", because: "not-in-feature-review" };

test.each<[string, readonly Lens[], unknown]>([
  [
    "every lens but UI/UX reviews the feature when the config lists them all",
    ["completeness", "conventions", "security", "ui-ux"],
    {
      applying: ["completeness", "conventions", "security"],
      notApplicable: [UI_UX_LEFT_OUT],
    },
  ],
  [
    "keeps the config's order of lenses",
    ["security", "ui-ux", "completeness"],
    {
      applying: ["security", "completeness"],
      notApplicable: [UI_UX_LEFT_OUT],
    },
  ],
  [
    "says nothing of a lens the config doesn't list",
    ["conventions"],
    { applying: ["conventions"], notApplicable: [] },
  ],
  [
    "applies no lens when the config lists only UI/UX",
    ["ui-ux"],
    { applying: [], notApplicable: [UI_UX_LEFT_OUT] },
  ],
])("%s", (_, lenses, expected) => {
  expect(featureReviewLenses(lenses)).toEqual(expected);
});
