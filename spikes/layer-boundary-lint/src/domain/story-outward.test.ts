import { expect, it } from "vitest";
import { runStory } from "../application/run-story.js";

it("is a test that imports outward", () => {
  expect(runStory).toBeDefined();
});
