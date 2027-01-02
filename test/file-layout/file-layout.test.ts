import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "vitest";
import { tempFolder } from "../utils/temp-folder.ts";
import { checkFileLayout } from "./file-layout.ts";

// A small repo laid out as ADR 0010 lays out files, with one break of each kind.
const sample: Record<string, string> = {
  "src/main.ts": 'import { story } from "./domain/work/story/story.ts";\n',
  "src/domain/work/story/story.ts":
    "export type Story = { readonly id: string };\n",
  "src/domain/work/story/story.test.ts":
    "export const a = 1;\nexport const b = 2;\n",
  "src/domain/work/story/types/story-status.ts":
    "export type StoryStatus = string;\n",
  "src/domain/work/story/constants/story-statuses.ts": [
    "/** The states a story moves through. */",
    "export const STORY_STATUSES = [",
    '  "ready",',
    "] as const;",
    "",
  ].join("\n"),
  "src/application/contracts/tracker/tracker.ts": "export type Tracker = {};\n",
  "src/application/contracts/tracker/fakes/fake-tracker.ts":
    "export class FakeTracker {}\n",
  "test/utils/temp-folder.ts": "export async function tempFolder() {}\n",
  "test/stub-claude/fixtures/recorded-events.json": "[]\n",
  "src/infrastructure/agent-runner/agent-runner.ts":
    "export class AgentRunner {}\n",
  "src/infrastructure/agent-runner/prompts/implementer.md": "# Implement\n",
  "src/infrastructure/sandbox-image/sandbox-image.ts":
    "export async function sandboxImage() {}\n",
  "src/infrastructure/sandbox-image/dockerfiles/node.Dockerfile":
    "FROM node:26-trixie-slim\n",
  // A function folded into the concept it decides about.
  "src/domain/work/story/waiting-on.ts":
    "export function waitingOn() { return []; }\n",
  "src/domain/work/story/waiting-on.test.ts": "",
  // A concept named like a kind, told apart by its main file.
  "src/domain/work/config/config.ts": "export type Config = {};\n",
  "src/domain/work/config/constants/default-config.ts":
    "export const DEFAULT_CONFIG = {};\n",

  // The breaks.
  "src/helper.ts": "export const helper = 1;\n",
  "src/domain/loose.ts": "export const loose = 1;\n",
  "src/domain/work/loose.ts": "export const loose = 1;\n",
  "src/domain/clock/clock.ts": "export type Clock = {};\n",
  "src/application/contracts/clock.ts": "export type Clock = {};\n",
  "test/loose.ts": "export const loose = 1;\n",
  "src/domain/work/story/two-exports.ts":
    "export type A = string;\nexport async function b() {}\n",
  "src/domain/work/story/re-exports.ts": 'export * from "./story.ts";\n',
  "src/domain/work/story/export-list.ts": "const a = 1;\nexport { a };\n",
  "src/domain/work/story/default-export.ts": "export default 1;\n",
  "src/domain/work/story/utils/nested/helper.ts": "export const helper = 1;\n",
  "src/domain/review/finding/types/evidence.ts":
    "export type Evidence = string;\n",
  "src/infrastructure/agent-runner/prompts/lenses/security.md": "# Review\n",
  "src/application/types/nested/problem.ts": "export type Problem = {};\n",
};

test("the layout check names every file and folder that breaks ADR 0010's rules, and nothing else", async () => {
  const root = await tempFolder("drain-file-layout-");
  for (const [file, source] of Object.entries(sample)) {
    const target = path.join(root, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, source);
  }

  expect(await checkFileLayout(root)).toEqual([
    "src/application/contracts/clock.ts: is a file in a folder that holds only folders",
    "src/application/types/nested: is a folder in a kind folder, which holds only files",
    "src/domain/clock: is a folder in src/domain/, which holds only the groups of GLOSSARY.md's sections",
    "src/domain/loose.ts: is a file in a folder that holds only folders",
    "src/domain/review/finding: is a concept folder without its main file, finding.ts",
    "src/domain/work/loose.ts: is a file in a folder that holds only folders",
    "src/domain/work/story/default-export.ts: has a default export",
    "src/domain/work/story/export-list.ts: exports through a list",
    "src/domain/work/story/re-exports.ts: re-exports another file",
    "src/domain/work/story/two-exports.ts: exports 2 names, where a file exports one",
    "src/domain/work/story/utils/nested: is a folder in a kind folder, which holds only files",
    "src/helper.ts: is a file in src/, which holds only main.ts and folders",
    "src/infrastructure/agent-runner/prompts/lenses: is a folder in a kind folder, which holds only files",
    "test/loose.ts: is a file in a folder that holds only folders",
  ]);
});

test("this repo follows ADR 0010's rules", async () => {
  const repo = path.resolve(import.meta.dirname, "..", "..");

  expect(await checkFileLayout(repo)).toEqual([]);
});
