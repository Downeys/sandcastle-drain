/**
 * Loads Playwright's `chromium` on first use, for host-side capture.
 *
 * `playwright` is an optional peer dependency: only projects that use the
 * Visual-Iteration Engine need it, so the drain step and the `visual` CLI call
 * this lazily instead of importing it at module load. (The capture seam itself
 * takes the browser as an argument; see capture.ts.) When the package is
 * missing, the import error becomes a `PlaywrightNotInstalledError` whose
 * message says how to install it.
 */
import type { BrowserTypeLike } from './capture.js';

export const PLAYWRIGHT_INSTALL_HINT =
  "Install it in this project with `npm install --save-dev playwright` (or your package manager's equivalent), then download the browser with `npx playwright install chromium`.";

export class PlaywrightNotInstalledError extends Error {
  constructor(cause: Error) {
    super(
      `Playwright is not installed, so the Visual-Iteration Engine cannot capture screenshots. ${PLAYWRIGHT_INSTALL_HINT} (${cause.message})`,
      { cause },
    );
    this.name = 'PlaywrightNotInstalledError';
  }
}

export type PlaywrightImporter = () => Promise<{ chromium: BrowserTypeLike }>;

// The specifier is cast so this package compiles without Playwright's types.
const importPlaywright: PlaywrightImporter = () =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  import('playwright' as any) as Promise<{ chromium: BrowserTypeLike }>;

export async function loadChromium(
  importer: PlaywrightImporter = importPlaywright,
): Promise<BrowserTypeLike> {
  try {
    return (await importer()).chromium;
  } catch (err) {
    if (isPackageNotFound(err)) throw new PlaywrightNotInstalledError(err);
    throw err;
  }
}

function isPackageNotFound(err: unknown): err is Error {
  return err instanceof Error && (err as { code?: unknown }).code === 'ERR_MODULE_NOT_FOUND';
}
