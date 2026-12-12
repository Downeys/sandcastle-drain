export type StoryEvent =
  | { kind: "step-started"; step: string }
  | { kind: "agent-call-finished" };
