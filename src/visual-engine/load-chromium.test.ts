import { describe, expect, it } from 'vitest';
import type { BrowserTypeLike } from './capture.js';
import { loadChromium, PlaywrightNotInstalledError } from './load-chromium.js';

const fakeChromium: BrowserTypeLike = {
  launch: async () => {
    throw new Error('not launched in this test');
  },
};

// The shape Node (and tsx) actually throw for `import('playwright')` when the
// package is absent.
function packageNotFound(): Error {
  return Object.assign(
    new Error("Cannot find package 'playwright' imported from /app/dist/visual-engine/load-chromium.js"),
    { code: 'ERR_MODULE_NOT_FOUND' },
  );
}

describe('loadChromium', () => {
  it('returns chromium from the playwright module', async () => {
    await expect(loadChromium(async () => ({ chromium: fakeChromium }))).resolves.toBe(
      fakeChromium,
    );
  });

  it('turns a missing playwright package into an error that says how to install it', async () => {
    const err = await loadChromium(async () => {
      throw packageNotFound();
    }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(PlaywrightNotInstalledError);
    const message = (err as Error).message;
    expect(message).toContain('npm install --save-dev playwright');
    expect(message).toContain('npx playwright install chromium');
    // Keeps the original resolution error, which says where Node looked.
    expect(message).toContain("Cannot find package 'playwright'");
  });

  it('rethrows any other import failure unchanged', async () => {
    const boom = new Error('playwright failed to initialise');
    await expect(
      loadChromium(async () => {
        throw boom;
      }),
    ).rejects.toBe(boom);
  });
});
