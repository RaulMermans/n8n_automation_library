import { describe, it, expect } from 'vitest';
import { makeEntry, variantOf } from './helpers.js';
import { parseCommand, runReviewSession, type SessionIO } from '../src/core/review-session.js';
import { buildReviewPack, packEligible, THEMES } from '../src/discovery/review-pack.js';
import { calibrationReport, curatedList, humanStatus } from '../src/discovery/calibration.js';
import { applyCurationEdit } from '../src/core/curation.js';
import type { CatalogEntry } from '../src/core/catalog.js';

describe('review session commands', () => {
  it('parses decisions, annotations and navigation', () => {
    expect(parseCommand('f')).toMatchObject({ kind: 'decide', edit: { status: 'featured', featured: true } });
    expect(parseCommand('R')).toMatchObject({ kind: 'decide', edit: { status: 'recommended', featured: false } });
    expect(parseCommand('archive')).toMatchObject({ kind: 'decide', edit: { status: 'archived' } });
    expect(parseCommand('score 7.5')).toMatchObject({ kind: 'annotate', edit: { quality_score: 7.5 } });
    expect(parseCommand('score 11')).toMatchObject({ kind: 'invalid' });
    expect(parseCommand('why Clean reusable agent')).toMatchObject({ kind: 'annotate', edit: { why_saved: 'Clean reusable agent' } });
    expect(parseCommand('note  check creds ')).toMatchObject({ kind: 'annotate', edit: { notes: 'check creds' } });
    expect(parseCommand('')).toMatchObject({ kind: 'move', delta: 1 });
    expect(parseCommand('s')).toMatchObject({ kind: 'move', delta: 1, label: 'skipped' });
    expect(parseCommand('p')).toMatchObject({ kind: 'move', delta: -1 });
    expect(parseCommand('g 3')).toEqual({ kind: 'goto', index: 2 });
    expect(parseCommand('q')).toEqual({ kind: 'quit' });
    expect(parseCommand('lol')).toMatchObject({ kind: 'invalid' });
  });
});

function scripted(lines: string[]) {
  const printed: string[] = [];
  const io: SessionIO = { print: (t) => printed.push(t), prompt: async () => (lines.length ? lines.shift()! : null) };
  return { io, printed };
}

describe('review session', () => {
  const entries = ['ai-agent.json', 'rag.json', 'memory.json', 'large.json'].map((f) => makeEntry(f));
  const byId = new Map(entries.map((e) => [e.id, e]));
  const setup = (initial: Record<string, object> = {}) => {
    let store: Record<string, any> = { ...initial };
    const writes: Record<string, any>[] = [];
    return {
      get: () => store,
      writes,
      opts: (lines: string[], extra: object = {}) => {
        const { io, printed } = scripted(lines);
        return {
          printed,
          o: { ids: entries.map((e) => e.id), title: 'test', load: (id: string) => byId.get(id) ?? null, render: (e: CatalogEntry, _c: unknown, p: number, t: number) => `CARD ${p}/${t} ${e.name}`,
            paths: () => 'PATHS', read: () => store, persist: (m: Record<string, any>) => { store = m; writes.push(m); }, io, ...extra },
        };
      },
    };
  };

  it('records human decisions in order and persists after each', async () => {
    const s = setup();
    const { o, printed } = s.opts(['why Great reference', 'score 8', 'r', 's', 'f', 'a']);
    const res = await runReviewSession(o);
    expect(res.decisions).toBe(3);
    expect(res.annotations).toBe(2);
    const [a, b, c, d] = entries.map((e) => e.id);
    expect(s.get()[a]).toEqual({ status: 'recommended', quality_score: 8, why_saved: 'Great reference' });
    expect(s.get()[b]).toBeUndefined(); // skipped
    expect(s.get()[c]).toEqual({ status: 'featured', featured: true });
    expect(s.get()[d]).toEqual({ status: 'archived' });
    expect(s.writes).toHaveLength(5);
    expect(printed.filter((p) => p.startsWith('\nCARD'))).toHaveLength(4);
  });
  it('navigates back, re-decides, quits cleanly, and resumes at the first undecided item', async () => {
    const s = setup();
    await runReviewSession(s.opts(['r', 'p', 'e', 'q']).o);
    const [a] = entries.map((e) => e.id);
    expect(s.get()[a]).toEqual({ status: 'reference' });
    const second = s.opts(['o', 'q']);
    await runReviewSession(second.o);
    expect(second.printed.some((p) => p.includes(`CARD 2/4`))).toBe(true);
    expect(second.printed).toContain('PATHS');
  });
  it('featured then recommended clears the featured flag (explicit human change only)', async () => {
    const s = setup();
    await runReviewSession(s.opts(['f', 'p', 'r', 'q']).o);
    expect(s.get()[entries[0].id]).toEqual({ status: 'recommended' });
  });
  it('reports when everything is already decided, unless --all', async () => {
    const all = Object.fromEntries(entries.map((e) => [e.id, { status: 'reference' }]));
    const s = setup(all);
    const done = s.opts([]);
    const res = await runReviewSession(done.o);
    expect(res.visited).toBe(0);
    expect(done.printed.join('\n')).toMatch(/already have a human decision/);
    const again = s.opts(['q'], { includeDecided: true });
    expect((await runReviewSession(again.o)).visited).toBe(1);
  });
  it('ends at end of input without writing anything unasked', async () => {
    const s = setup();
    await runReviewSession(s.opts(['n', 'n', 'bogus', '?']).o);
    expect(s.writes).toHaveLength(0);
  });
});

describe('review pack', () => {
  // a synthetic corpus: many variants per theme so selection rules are exercised
  const corpus = (): CatalogEntry[] => {
    const out: CatalogEntry[] = [];
    const files = ['ai-agent.json', 'rag.json', 'memory.json', 'large.json', 'multi-integration.json', 'vector-db.json', 'code-heavy.json'];
    let k = 0;
    for (const f of files) for (let i = 0; i < 12; i++) {
      const e = makeEntry(variantOf(f, `v${k}`), { name: `${f} variant ${k}`, redistributable: i % 3 !== 0 });
      e.provenance.logic_hash = e.provenance.content_hash; // treat as distinct logic for this test
      out.push(e); k++;
    }
    out.push(makeEntry('rag.json', { synthetic: true, name: 'Synthetic rag' }));
    return out;
  };
  it('is deterministic and independent of input order', () => {
    const a = buildReviewPack(corpus(), 40);
    const b = buildReviewPack([...corpus()].reverse(), 40);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
  it('excludes synthetic, curated and cautioned workflows; never repeats ids or names', () => {
    const c = corpus();
    c[0].curation = { ...c[0].curation, status: 'recommended' };
    const p = buildReviewPack(c, 60);
    const ids = p.candidates.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(c[0].id);
    expect(p.candidates.some((x) => x.name === 'Synthetic rag')).toBe(false);
    expect(new Set(p.candidates.map((x) => x.name)).size).toBe(ids.length);
    for (const id of ids) expect(packEligible(c.find((e) => e.id === id)!)).toBe(true);
  });
  it('spreads slots across themes round-robin and caps catalog-only per theme when possible', () => {
    const p = buildReviewPack(corpus(), 30);
    const firstRound = p.candidates.slice(0, 10).map((x) => x.theme);
    expect(new Set(firstRound).size).toBeGreaterThan(3);
    for (const t of THEMES) {
      const inTheme = p.candidates.filter((x) => x.theme === t.id);
      expect(inTheme.filter((x) => !x.redistributable).length).toBeLessThanOrEqual(6);
    }
    expect(p.composition.downloadable + p.composition.catalog_only).toBe(p.size);
  });
});

describe('calibration report & curated list', () => {
  const entries = ['ai-agent.json', 'rag.json', 'memory.json', 'large.json', 'basic.json'].map((f) => makeEntry(f));
  const curate = (list: CatalogEntry[], edits: Record<number, object>) => {
    let map: Record<string, any> = {};
    for (const [i, edit] of Object.entries(edits)) map = applyCurationEdit(map, list[+i].id, edit as never);
    return list.map((e) => ({ ...e, curation: { ...e.curation, ...(map[e.id] ?? {}) } }));
  };
  it('reports nothing reviewed when there is no human curation', () => {
    const r = calibrationReport(entries);
    expect(r.reviewed).toBe(0);
    expect(r.by_status).toEqual({});
    expect(r.note).toMatch(/No human curation/);
  });
  it('aggregates discovery and complexity by human status without changing anything', () => {
    const c = curate(entries, { 0: { status: 'featured', featured: true, quality_score: 9 }, 1: { status: 'recommended' }, 4: { status: 'archived' }, 3: { quality_score: 4 } });
    const before = JSON.stringify(c);
    const r = calibrationReport(c, [c[0].id, c[2].id]);
    expect(JSON.stringify(c)).toBe(before);
    expect(r.reviewed).toBe(4);
    expect(r.by_status).toEqual({ featured: 1, recommended: 1, archived: 1, 'rated-only': 1 });
    expect(r.review_pack).toEqual({ size: 2, reviewed: 1 });
    expect(r.by_human_status.featured.discovery_score!.n).toBe(1);
    expect(r.quality_score).toMatchObject({ n: 2, min: 4, max: 9 });
    expect(Object.keys(r.signals_among_featured_or_recommended)).toContain('agentic');
    expect(Object.keys(r.cautions_among_archived)).toContain('very-small');
    expect(JSON.stringify(calibrationReport([...c].reverse(), [c[2].id, c[0].id]))).toBe(JSON.stringify(r));
  });
  it('curated list is human-only, excludes archived, featured first', () => {
    const c = curate(entries, { 1: { status: 'recommended' }, 0: { featured: true }, 4: { status: 'archived' } });
    const l = curatedList(c);
    expect(l.workflows.map((w) => w.id)).toEqual([c[0].id, c[1].id]);
    expect(humanStatus(c[0])).toBe('featured');
    expect(curatedList(entries).count).toBe(0);
  });
});
