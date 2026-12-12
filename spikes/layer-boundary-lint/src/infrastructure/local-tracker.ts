import { readFile } from "node:fs/promises";
import { AcceptanceCriteria } from "../domain/acceptance-criteria.js";
import { Story } from "../domain/story.js";

export class LocalTracker {
  async read(path: string): Promise<Story> {
    const text = await readFile(path, "utf8");
    return new Story(text, new AcceptanceCriteria([]));
  }
}
