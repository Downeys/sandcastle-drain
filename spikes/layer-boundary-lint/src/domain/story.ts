import { AcceptanceCriteria } from "./acceptance-criteria.js";

export class Story {
  constructor(
    readonly title: string,
    readonly criteria: AcceptanceCriteria,
  ) {}
}
