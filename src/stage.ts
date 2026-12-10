/**
 * Stages library-bundled markdown into the host project's `.sandcastle-drain/staged/`
 * so the implementer and reviewer agents — running inside per-issue worktrees —
 * can read the canonical principles and agent-docs from inside the sandbox.
 *
 * The orchestrator bind-mounts `<host-cwd>/.sandcastle-drain/staged/` into each
 * per-issue sandbox at the same relative path (read-only), so the agent can
 * `Read .sandcastle-drain/staged/principles/testing.md` from inside the worktree.
 *
 * Prompt templates are NOT staged here — they're rendered in memory by
 * `src/render-prompt.ts` and passed to `sandcastle.run()` as `prompt: <string>`.
 *
 * Library content is resolved relative to `import.meta.dirname`. The build
 * script (`scripts/copy-library-assets.mjs`) copies `src/content/` next to the
 * compiled `dist/stage.js` so the same resolver works under tsx (dev) and node
 * (`dist/`).
 *
 * This module also owns host-rubric-flag detection (`detectRubricFlags`) so the
 * reviewer prompt can degrade gracefully when the glossary (`GLOSSARY.md` or
 * `CONTEXT.md` — ADR 0006) or `docs/adr/` are absent or empty. The result is
 * memoized per cwd so a 200-issue drain pays for the disk probes once.
 */
import { cp, mkdir, rm } from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const STAGED_DIR_RELATIVE = '.sandcastle-drain/staged';

/**
 * Absolute POSIX path inside the sandbox where the staged content is mounted.
 * Sandcastle mounts each worktree at /home/agent/workspace (documented in
 * @ai-hero/sandcastle's MountConfig). Passing an absolute POSIX sandboxPath
 * sidesteps sandcastle's platform-native path.resolve, which on Windows
 * mangles relative sandboxPath values into `C:\home\agent\workspace\...`
 * and triggers Docker's "too many colons" mount parser.
 */
export const STAGED_SANDBOX_PATH = '/home/agent/workspace/.sandcastle-drain/staged';

/**
 * Idempotently writes the library's content into `<cwd>/.sandcastle-drain/staged/`.
 * Removes any prior staged tree first so a library upgrade is reflected
 * immediately rather than merged into stale files.
 *
 * Safe to call once per CLI invocation, before the drain loop begins.
 */
export async function stage(cwd: string): Promise<void> {
  const libraryRoot = import.meta.dirname;
  const libraryContent = join(libraryRoot, 'content');

  const stagedDir = join(cwd, STAGED_DIR_RELATIVE);
  const stagedPrinciples = join(stagedDir, 'principles');
  const stagedAgentDocs = join(stagedDir, 'agent-docs');

  await rm(stagedDir, { recursive: true, force: true });
  await mkdir(stagedPrinciples, { recursive: true });
  await mkdir(stagedAgentDocs, { recursive: true });

  await cp(join(libraryContent, 'principles'), stagedPrinciples, { recursive: true });
  await cp(join(libraryContent, 'agent-docs'), stagedAgentDocs, { recursive: true });
}

/**
 * Rubric-availability flags the reviewer template branches on. `glossaryFile`
 * names the host's glossary file when one exists at the host root and is
 * non-empty — an empty stub shouldn't enable the glossary rubric category.
 * `GLOSSARY.md` is preferred (matches upstream mattpocock/skills v1.3+); the
 * older `CONTEXT.md` name is accepted as a fallback. See ADR 0006. `hasAdrs`
 * is true when `docs/adr/` exists at the host root and contains at least one
 * `.md` file other than `README.md`.
 *
 * `hasVisualRubric` / `hasPreviewAdapterConfig` are the project-wide gate for
 * the Visual-Iteration Engine (per ADR 0004 + the canonical paths below):
 * if either is absent, the engine is skipped *regardless of issue labels*.
 */
export type GlossaryFile = 'GLOSSARY.md' | 'CONTEXT.md';

export interface HostRubricFlags {
  readonly glossaryFile: GlossaryFile | null;
  readonly hasAdrs: boolean;
  readonly hasVisualRubric: boolean;
  readonly hasPreviewAdapterConfig: boolean;
}

/**
 * The glossary filenames the reviewer accepts, in preference order. The first
 * entry that exists at the host root and is non-empty wins.
 */
const GLOSSARY_FILES: readonly GlossaryFile[] = ['GLOSSARY.md', 'CONTEXT.md'];

/**
 * Canonical paths the engine gate looks at, relative to the host project root.
 *
 * The rubric file is opaque to the engine (per ADR 0003 / the `Rubric = unknown`
 * type) — markdown is the convention because rubrics are mostly prose (art
 * directions + slop signals, see the glossary's [[Visual rubric]] entry in
 * GLOSSARY.md or CONTEXT.md).
 *
 * The preview-adapter config is JSON because it feeds `createPreviewAdapter`,
 * whose options are a structured argv + URLs object.
 */
export const VISUAL_RUBRIC_PATH_RELATIVE = '.sandcastle-drain/visual-rubric.md';
export const PREVIEW_ADAPTER_CONFIG_PATH_RELATIVE = '.sandcastle-drain/preview-adapter.json';

const rubricFlagsCache = new Map<string, HostRubricFlags>();

/**
 * Detects whether the host project has a populated glossary file (preferring
 * `GLOSSARY.md`, falling back to `CONTEXT.md` — ADR 0006) and/or a non-empty
 * `docs/adr/` directory. Memoized per `cwd` so the reviewer can call this once
 * per issue and only the first call hits disk.
 *
 * Exposed for the orchestrator to pass into the reviewer's prompt rendering.
 * The wrapper does not call this for the implementer prompt — the implementer
 * is supposed to populate the glossary / ADRs as part of its work and shouldn't
 * be told they're absent.
 */
export function detectRubricFlags(cwd: string): HostRubricFlags {
  const cached = rubricFlagsCache.get(cwd);
  if (cached !== undefined) return cached;
  const result: HostRubricFlags = {
    glossaryFile: pickGlossaryFile(cwd),
    hasAdrs: hasAnyAdr(cwd),
    hasVisualRubric: hasNonEmptyFile(cwd, VISUAL_RUBRIC_PATH_RELATIVE),
    hasPreviewAdapterConfig: hasNonEmptyFile(cwd, PREVIEW_ADAPTER_CONFIG_PATH_RELATIVE),
  };
  rubricFlagsCache.set(cwd, result);
  return result;
}

/**
 * Engine-gate convenience: true iff the host project has both a visual rubric
 * and a preview-adapter config. The drain's per-issue gate ANDs this with the
 * issue's `ui` label (per ADR 0004). Project-level absence is a free skip — no
 * issue in a project without these files ever invokes the engine, even when
 * labeled `ui`.
 */
export function isVisualEngineConfigured(cwd: string): boolean {
  const f = detectRubricFlags(cwd);
  return f.hasVisualRubric && f.hasPreviewAdapterConfig;
}

/**
 * The loaded values the engine needs at invocation time. Construction of the
 * actual `PreviewAdapter` (which spawns a process) is deferred to the engine
 * call site — this loader only reads the JSON config, so detection-time disk
 * probes stay side-effect-free.
 *
 * The rubric is returned as its raw string contents — the engine's `Rubric`
 * type is `unknown`, so the host's file is forwarded verbatim to the critic.
 *
 * Returns `null` when either file is absent (or empty / invalid JSON) so the
 * caller can pair this with `isVisualEngineConfigured` and reach for a single
 * "engine skipped" branch.
 */
export interface LoadedVisualConfig {
  readonly rubric: string;
  /** Parsed JSON contents of the preview-adapter config file. Opaque here. */
  readonly previewAdapterConfig: unknown;
}

export function loadVisualConfig(cwd: string): LoadedVisualConfig | null {
  const rubricPath = join(cwd, VISUAL_RUBRIC_PATH_RELATIVE);
  const previewPath = join(cwd, PREVIEW_ADAPTER_CONFIG_PATH_RELATIVE);
  if (!existsSync(rubricPath) || !existsSync(previewPath)) return null;

  let rubric: string;
  try {
    rubric = readFileSync(rubricPath, 'utf8');
  } catch {
    return null;
  }
  if (rubric.length === 0) return null;

  let previewAdapterConfig: unknown;
  try {
    const raw = readFileSync(previewPath, 'utf8');
    if (raw.trim().length === 0) return null;
    previewAdapterConfig = JSON.parse(raw);
  } catch {
    return null;
  }

  return { rubric, previewAdapterConfig };
}

/** Test-only escape hatch: clears the memoization table. */
export function resetRubricFlagsCache(): void {
  rubricFlagsCache.clear();
}

function pickGlossaryFile(cwd: string): GlossaryFile | null {
  for (const name of GLOSSARY_FILES) {
    if (hasNonEmptyFile(cwd, name)) return name;
  }
  return null;
}

function hasAnyAdr(cwd: string): boolean {
  const dir = join(cwd, 'docs', 'adr');
  if (!existsSync(dir)) return false;
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return false;
  }
  return entries.some((name) => name.endsWith('.md') && name !== 'README.md');
}

function hasNonEmptyFile(cwd: string, relativePath: string): boolean {
  const path = join(cwd, relativePath);
  if (!existsSync(path)) return false;
  try {
    return statSync(path).size > 0;
  } catch {
    return false;
  }
}
