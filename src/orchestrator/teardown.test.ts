import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execa } from 'execa';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isWindowsTeardownError, tryRecoverCommits } from './teardown.js';

describe('isWindowsTeardownError', () => {
  it('is true on win32 when the message contains the teardown marker', () => {
    const err = new Error('WorktreeManager.remove: Function not implemented');
    expect(isWindowsTeardownError(err, 'win32')).toBe(true);
  });

  it('is false on linux even when the message contains the teardown marker', () => {
    const err = new Error('WorktreeManager.remove: Function not implemented');
    expect(isWindowsTeardownError(err, 'linux')).toBe(false);
  });

  it('is false on win32 when the message is unrelated', () => {
    const err = new Error('Claude run ended with is_error: true');
    expect(isWindowsTeardownError(err, 'win32')).toBe(false);
  });

  it('is false for non-Error values', () => {
    expect(isWindowsTeardownError('Function not implemented', 'win32')).toBe(false);
    expect(isWindowsTeardownError(undefined, 'win32')).toBe(false);
    expect(isWindowsTeardownError(null, 'win32')).toBe(false);
    expect(isWindowsTeardownError({ message: 'Function not implemented' }, 'win32')).toBe(false);
  });
});

describe('tryRecoverCommits', () => {
  let repo: string;

  beforeEach(async () => {
    repo = mkdtempSync(join(tmpdir(), 'teardown-test-'));
    await execa('git', ['init', '-b', 'main'], { cwd: repo });
    await execa('git', ['config', 'user.email', 'test@example.com'], { cwd: repo });
    await execa('git', ['config', 'user.name', 'Test'], { cwd: repo });
    await execa('git', ['config', 'commit.gpgsign', 'false'], { cwd: repo });
    writeFileSync(join(repo, 'README.md'), 'base\n');
    await execa('git', ['add', '.'], { cwd: repo });
    await execa('git', ['commit', '-m', 'base'], { cwd: repo });
    await execa('git', ['checkout', '-b', 'agent/issue-x'], { cwd: repo });
    writeFileSync(join(repo, 'file.txt'), 'agent work\n');
    await execa('git', ['add', '.'], { cwd: repo });
    await execa('git', ['commit', '-m', 'agent commit'], { cwd: repo });
    await execa('git', ['checkout', 'main'], { cwd: repo });
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it('on win32 with the teardown error, reads back the branch-ahead commit', async () => {
    const runError = new Error('WorktreeManager.remove: Function not implemented');
    const recovered = await tryRecoverCommits({
      result: undefined,
      runError,
      branch: 'agent/issue-x',
      cwd: repo,
      platform: 'win32',
    });
    expect(recovered).toHaveLength(1);
    expect(recovered[0].sha).toMatch(/^[0-9a-f]{40}$/);
  });

  it('on linux with the teardown-marker error, returns []', async () => {
    const runError = new Error('WorktreeManager.remove: Function not implemented');
    const recovered = await tryRecoverCommits({
      result: undefined,
      runError,
      branch: 'agent/issue-x',
      cwd: repo,
      platform: 'linux',
    });
    expect(recovered).toEqual([]);
  });

  it('on win32 with an unrelated error (e.g. is_error from sandcastle 0.13.0), returns []', async () => {
    const runError = new Error('Claude final result had is_error: true');
    const recovered = await tryRecoverCommits({
      result: undefined,
      runError,
      branch: 'agent/issue-x',
      cwd: repo,
      platform: 'win32',
    });
    expect(recovered).toEqual([]);
  });
});
