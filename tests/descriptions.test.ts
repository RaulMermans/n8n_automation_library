import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deriveDescription, extractDescription, sidecarDescriptionSection } from '../src/core/naming.js';

const md = (f: string) => readFileSync(join(import.meta.dirname, 'fixtures/readmes', f), 'utf8');
const d = (f: string, name = 'Some workflow') => deriveDescription({}, md(f), name);

describe('description extraction (v1.1.0)', () => {
  it('skips a placeholder heading and takes the substantive paragraph below it', () => {
    expect(d('placeholder-heading.md')).toBe('The workflow operates through a three-step process that handles incoming chat messages with tool orchestration.');
  });
  it('skips an H1 title and reads the Overview section', () => {
    expect(d('title-then-overview.md', 'Weather via Slack')).toBe('This workflow provides real-time weather updates via Slack using a custom Slack command.');
  });
  it('unwraps prose wrapped in a ```markdown fence', () => {
    expect(d('markdown-fence.md')).toBe('This powerful template is an n8n workflow that automates cryptocurrency market analysis and emails reports.');
  });
  it('drops short label lines such as "Workflow Overview"', () => {
    expect(d('label-line.md')).toBe('Zoom Attendance Evaluator is an n8n automation workflow that evaluates attendance and sends follow-up emails.');
  });
  it('returns null when the only text repeats the workflow name', () => {
    expect(d('name-echo.md', 'Store the data received from the CocktailDB API in JSON')).toBeNull();
  });
  it('returns null (never invents) when there is no prose', () => {
    expect(d('nothing-substantive.md')).toBeNull();
  });
  it('keeps a short plain description when nothing longer exists', () => {
    expect(d('short-plain.md')).toBe('Companion workflow for Xero node docs');
  });
  it('stops at the generated "Nodes Used" footer', () => {
    const section = sidecarDescriptionSection(md('short-plain.md'))!;
    expect(section).not.toMatch(/Nodes Used|Import/);
  });
  it('prefers the workflow JSON description, but ignores a placeholder there', () => {
    expect(deriveDescription({ description: 'Posts a daily digest of new GitHub issues to a Slack channel.' }, md('short-plain.md'))).toBe('Posts a daily digest of new GitHub issues to a Slack channel.');
    expect(deriveDescription({ description: 'Workflow Description' }, md('short-plain.md'))).toBe('Companion workflow for Xero node docs');
  });
  it('caps long text at 400 chars and is deterministic', () => {
    const long = 'word '.repeat(300);
    const out = extractDescription(long)!;
    expect(out.length).toBeLessThanOrEqual(400);
    expect(extractDescription(long)).toBe(out);
  });
});

describe('generated boilerplate (Zie619)', () => {
  it('is treated as a placeholder, not a description', () => {
    expect(deriveDescription({ description: 'Automated workflow: Image to license plate number. This workflow processes data and performs automated tasks.' }, null)).toBeNull();
    expect(deriveDescription({ description: 'This workflow processes data and performs automated tasks.' }, null)).toBeNull();
  });
});
