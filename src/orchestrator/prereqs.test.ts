import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LABEL_DEFINITIONS,
  missingSkillsMessage,
  probeSkills,
  sandboxPnpmEnv,
  SANDBOX_VIRTUAL_STORE_DIR,
} from './prereqs.js';

describe('probeSkills', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'sandcastle-drain-skills-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function installSkill(dirName: string): void {
    const dir = join(root, '.claude', 'skills', dirName);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${dirName}\n---\n`);
  }

  it('reports nothing missing when tdd and diagnosing-bugs are installed', () => {
    installSkill('tdd');
    installSkill('diagnosing-bugs');
    expect(probeSkills(root)).toEqual([]);
  });

  it('accepts `diagnose`, the name upstream used before renaming it to diagnosing-bugs', () => {
    installSkill('tdd');
    installSkill('diagnose');
    expect(probeSkills(root)).toEqual([]);
  });

  it('reports each missing skill by its current upstream name', () => {
    expect(probeSkills(root)).toEqual(['tdd', 'diagnosing-bugs']);
  });

  it('does not count a skill directory without a SKILL.md', () => {
    installSkill('tdd');
    mkdirSync(join(root, '.claude', 'skills', 'diagnosing-bugs'), { recursive: true });
    expect(probeSkills(root)).toEqual(['diagnosing-bugs']);
  });
});

describe('missingSkillsMessage', () => {
  it('names the missing skills and gives an install command in the skills CLI --skill form', () => {
    const message = missingSkillsMessage(['tdd', 'diagnosing-bugs']);
    expect(message).toContain('missing required skills under .claude/skills/: tdd, diagnosing-bugs');
    expect(message).toContain(
      'npx skills@latest add mattpocock/skills --skill tdd --skill diagnosing-bugs -a claude-code --copy -y',
    );
  });

  it('only asks to install the skills that are missing', () => {
    expect(missingSkillsMessage(['diagnosing-bugs'])).toContain(
      'add mattpocock/skills --skill diagnosing-bugs -a claude-code',
    );
  });
});

describe('sandboxPnpmEnv', () => {
  it('redirects pnpm\'s virtual store off the bind mount on Windows hosts', () => {
    expect(sandboxPnpmEnv('win32')).toEqual({
      npm_config_virtual_store_dir: SANDBOX_VIRTUAL_STORE_DIR,
    });
  });

  it('points the virtual store at a container-Linux path outside the workspace mount', () => {
    // The agent worktree is bind-mounted at /home/agent/workspace; the virtual
    // store must live elsewhere on the container fs, or the EACCES returns.
    expect(SANDBOX_VIRTUAL_STORE_DIR.startsWith('/home/agent/')).toBe(true);
    expect(SANDBOX_VIRTUAL_STORE_DIR.startsWith('/home/agent/workspace')).toBe(
      false,
    );
  });

  it('is a no-op on non-Windows hosts, where the bind mount is native', () => {
    expect(sandboxPnpmEnv('linux')).toEqual({});
    expect(sandboxPnpmEnv('darwin')).toEqual({});
  });
});

describe('LABEL_DEFINITIONS', () => {
  it('includes `ui` so probeLabels idempotently creates it (Visual-Iteration Engine gate)', () => {
    const ui = LABEL_DEFINITIONS.find((d) => d.name === 'ui');
    expect(ui).toBeDefined();
    expect(ui?.description).toMatch(/visual/i);
    expect(ui?.color).toMatch(/^[0-9A-Fa-f]{6}$/);
  });
});
