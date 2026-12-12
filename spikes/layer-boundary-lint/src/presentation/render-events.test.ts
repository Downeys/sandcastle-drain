import { expect, it } from "vitest";
import { renderEvent } from "./render-events.js";

it("renders a finished agent call", () => {
  expect(renderEvent({ kind: "agent-call-finished" })).toBe("done");
});
