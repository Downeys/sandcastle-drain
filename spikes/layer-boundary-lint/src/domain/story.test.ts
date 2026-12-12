import { describe, expect, it } from "vitest";
import { AcceptanceCriteria } from "./acceptance-criteria.js";
import { Story } from "./story.js";

describe("Story", () => {
  it("keeps its acceptance criteria", () => {
    const story = new Story("a", new AcceptanceCriteria(["b"]));
    expect(story.criteria.statements).toEqual(["b"]);
  });
});
