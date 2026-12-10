import { describe, expect, it } from 'vitest';
import { renderPrompt, substitute } from './render-prompt.js';

describe('substitute()', () => {
  it('replaces a single placeholder', () => {
    expect(substitute('hello {{NAME}}', { NAME: 'world' })).toBe('hello world');
  });

  it('replaces multiple distinct placeholders', () => {
    expect(
      substitute('issue #{{NUM}} — {{TITLE}}', { NUM: '42', TITLE: 'do the thing' }),
    ).toBe('issue #42 — do the thing');
  });

  it('replaces every occurrence of a repeated placeholder', () => {
    expect(substitute('{{N}} + {{N}} = ?', { N: '2' })).toBe('2 + 2 = ?');
  });

  it('leaves text without placeholders unchanged', () => {
    expect(substitute('no placeholders here', { UNUSED: 'x' })).toBe('no placeholders here');
  });

  it('throws when a placeholder has no matching key in vars', () => {
    expect(() => substitute('hello {{MISSING}}', { OTHER: 'x' })).toThrow(/MISSING/);
  });

  it('keeps the contents of {{#if FLAG}}…{{/if}} when flags[FLAG] is true', () => {
    expect(
      substitute('a{{#if SHOW}}b{{/if}}c', {}, { SHOW: true }),
    ).toBe('abc');
  });

  it('strips the contents of {{#if FLAG}}…{{/if}} when flags[FLAG] is false', () => {
    expect(
      substitute('a{{#if SHOW}}b{{/if}}c', {}, { SHOW: false }),
    ).toBe('ac');
  });

  it('handles multiple sibling conditional blocks independently', () => {
    const tpl = '[{{#if A}}A{{/if}}][{{#if B}}B{{/if}}]';
    expect(substitute(tpl, {}, { A: true, B: false })).toBe('[A][]');
    expect(substitute(tpl, {}, { A: false, B: true })).toBe('[][B]');
    expect(substitute(tpl, {}, { A: true, B: true })).toBe('[A][B]');
    expect(substitute(tpl, {}, { A: false, B: false })).toBe('[][]');
  });

  it('processes conditionals before placeholder substitution', () => {
    expect(
      substitute('{{#if SHOW}}name={{NAME}}{{/if}}', { NAME: 'world' }, { SHOW: true }),
    ).toBe('name=world');
  });

  it('drops placeholders inside a stripped conditional without requiring vars', () => {
    expect(
      substitute('{{#if SHOW}}{{MISSING}}{{/if}}stable', {}, { SHOW: false }),
    ).toBe('stable');
  });

  it('throws when a conditional names a flag not in the flags map', () => {
    expect(() => substitute('{{#if UNKNOWN}}x{{/if}}', {})).toThrow(/UNKNOWN/);
  });

  it('matches conditional blocks across newlines', () => {
    const tpl = 'before\n{{#if SHOW}}line one\nline two\n{{/if}}after';
    expect(substitute(tpl, {}, { SHOW: true })).toBe('before\nline one\nline two\nafter');
    expect(substitute(tpl, {}, { SHOW: false })).toBe('before\nafter');
  });
});

describe('renderPrompt()', () => {
  it('renders the implementer template with all required vars substituted', async () => {
    const out = await renderPrompt('implementer', {
      ISSUE_NUMBER: '7',
      ISSUE_TITLE: 'Demonstrate rendering',
      SIBLING_CONTEXT: '<no siblings yet>',
    });
    expect(out).toContain('# Working on issue #7');
    expect(out).toContain('**#7 — Demonstrate rendering**');
    expect(out).toContain('<no siblings yet>');
    expect(out).toContain('Closes #7');
    expect(out).not.toMatch(/\{\{[A-Z_]+\}\}/);
  });

  it('tells the implementer the run is unattended and how to handle skill prompts', async () => {
    const out = await renderPrompt('implementer', {
      ISSUE_NUMBER: '7',
      ISSUE_TITLE: 'Demonstrate rendering',
      SIBLING_CONTEXT: '<no siblings yet>',
    });
    const matches = out.match(/This run is unattended\./g) ?? [];
    expect(matches).toHaveLength(1);
    expect(out).toMatch(/record it in the commit body/);
    expect(out).toMatch(/seams you chose to test/);
    expect(out).toMatch(/without waiting for input/);
    expect(out).toMatch(/carry on with the skill you're in/);
  });

  it('tells the fixer the run is unattended and how to handle skill prompts', async () => {
    const out = await renderPrompt('fixer', {
      ISSUE_NUMBER: '7',
      BRANCH: 'agent/issue-7',
      CI_FAILURE_EXCERPT: '<ci failure>',
      LAST_COMMIT_SHA: 'abc1234',
    });
    const matches = out.match(/This run is unattended\./g) ?? [];
    expect(matches).toHaveLength(1);
    expect(out).toMatch(/record it in the commit body/);
    expect(out).toMatch(/without waiting for input/);
    expect(out).toMatch(/carry on with the skill you're in/);
  });

  it('renders the reviewer template naming GLOSSARY.md when HAS_GLOSSARY is true and GLOSSARY_FILE is GLOSSARY.md', async () => {
    const out = await renderPrompt(
      'reviewer',
      {
        ISSUE_NUMBER: '11',
        BRANCH: 'agent/issue-11',
        GLOSSARY_FILE: 'GLOSSARY.md',
      },
      { HAS_GLOSSARY: true, HAS_ADRS: true, HAS_PROJECT_RULES: true },
    );
    expect(out).toContain('# Reviewer for issue #11');
    expect(out).toContain('`agent/issue-11`');
    expect(out).toContain('GLOSSARY.md');
    expect(out).not.toMatch(/CONTEXT\.md/);
    expect(out).toContain('docs/adr');
    expect(out).toContain('Glossary & ADR alignment');
    expect(out).toContain('Project-specific aggregate rules');
    expect(out).not.toMatch(/\{\{[A-Z_]+\}\}/);
    expect(out).not.toMatch(/\{\{#if/);
    expect(out).not.toMatch(/\{\{\/if\}\}/);
  });

  it('renders the reviewer template naming CONTEXT.md when GLOSSARY_FILE is CONTEXT.md', async () => {
    const out = await renderPrompt(
      'reviewer',
      {
        ISSUE_NUMBER: '11',
        BRANCH: 'agent/issue-11',
        GLOSSARY_FILE: 'CONTEXT.md',
      },
      { HAS_GLOSSARY: true, HAS_ADRS: true, HAS_PROJECT_RULES: true },
    );
    expect(out).toContain('CONTEXT.md');
    expect(out).not.toMatch(/GLOSSARY\.md/);
    expect(out).toContain('Glossary & ADR alignment');
    expect(out).not.toMatch(/\{\{[A-Z_]+\}\}/);
    expect(out).not.toMatch(/\{\{#if/);
    expect(out).not.toMatch(/\{\{\/if\}\}/);
  });

  it('strips both glossary sections and ADR sections when all flags are false', async () => {
    const out = await renderPrompt(
      'reviewer',
      {
        ISSUE_NUMBER: '11',
        BRANCH: 'agent/issue-11',
      },
      { HAS_GLOSSARY: false, HAS_ADRS: false, HAS_PROJECT_RULES: false },
    );
    expect(out).not.toMatch(/GLOSSARY\.md/);
    expect(out).not.toMatch(/CONTEXT\.md/);
    expect(out).not.toMatch(/docs\/adr/);
    expect(out).not.toMatch(/Glossary & ADR alignment/);
    expect(out).not.toMatch(/Project-specific aggregate rules/);
    expect(out).not.toMatch(/\{\{#if/);
    expect(out).not.toMatch(/\{\{\/if\}\}/);
  });

  it('keeps the glossary sections but strips ADR sections when only HAS_GLOSSARY is true', async () => {
    const out = await renderPrompt(
      'reviewer',
      {
        ISSUE_NUMBER: '11',
        BRANCH: 'agent/issue-11',
        GLOSSARY_FILE: 'GLOSSARY.md',
      },
      { HAS_GLOSSARY: true, HAS_ADRS: false, HAS_PROJECT_RULES: true },
    );
    expect(out).toContain('**Glossary** — `GLOSSARY.md`');
    expect(out).toContain('Verbatim names from `GLOSSARY.md`');
    expect(out).not.toMatch(/docs\/adr/);
    expect(out).not.toMatch(/ADR mapping/);
    expect(out).toContain('Glossary & ADR alignment');
    expect(out).not.toMatch(/\{\{#if/);
    expect(out).not.toMatch(/\{\{\/if\}\}/);
  });

  it('keeps ADR sections but strips the glossary sections when only HAS_ADRS is true', async () => {
    const out = await renderPrompt(
      'reviewer',
      {
        ISSUE_NUMBER: '11',
        BRANCH: 'agent/issue-11',
      },
      { HAS_GLOSSARY: false, HAS_ADRS: true, HAS_PROJECT_RULES: true },
    );
    expect(out).not.toMatch(/GLOSSARY\.md/);
    expect(out).not.toMatch(/CONTEXT\.md/);
    expect(out).not.toMatch(/Verbatim names from/);
    expect(out).toContain('docs/adr');
    expect(out).toContain('ADR mapping');
    expect(out).toContain('Glossary & ADR alignment');
    expect(out).not.toMatch(/\{\{#if/);
    expect(out).not.toMatch(/\{\{\/if\}\}/);
  });

  it('renders the slop-check template with screenshots + rubric substituted', async () => {
    const out = await renderPrompt('slop-check', {
      SCREENSHOTS_BLOCK: '- route `/` × breakpoint `375` → `/home/agent/captures/root-375.png`',
      RUBRIC_BLOCK: 'tasteful, accessible',
    });
    expect(out).toContain('# Slop-Check critic');
    expect(out).toContain('/home/agent/captures/root-375.png');
    expect(out).toContain('tasteful, accessible');
    expect(out).not.toMatch(/\{\{[A-Z_]+\}\}/);
  });
});
