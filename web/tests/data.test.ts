import { describe, it, expect, beforeEach, vi } from 'vitest';
import { parseFilters, serializeFilters, libraryHref, type Vocab } from '@/lib/url-state';
import { DEFAULT_FILTERS } from '@/lib/search';
import { loadEntry, loadEntries, loadIndex, loadWorkflowJson, resetIndexCache, resetShardCache, shardUrl, dataUrl, DataError } from '@/lib/data';
import { downloadFilename, duplicateSourceUrl, jsonAvailability, copyText, downloadText } from '@/lib/json-actions';
import { entry, fakeFetch, RECORDS } from './fixtures';

const VOCAB: Vocab = { categories: ['ai-agents', 'research'], complexity: ['beginner', 'advanced'], architecture: ['rag', 'ai-agent'], integrations: ['Slack', 'Google Sheets'], sources: ['zie619'], structure: ['likely-importable', 'structurally-degraded', 'structurally-broken', 'reference-showcase'] };

describe('URL state', () => {
  it('parses a shareable library URL', () => {
    const { filters, invalid } = parseFilters(new URLSearchParams('category=ai-agents&complexity=advanced&integration=Slack&integration=Google%20Sheets&downloadable=1'), VOCAB);
    expect(filters).toMatchObject({ category: ['ai-agents'], complexity: ['advanced'], integration: ['Slack', 'Google Sheets'], downloadable: true, synthetic: 'hide' });
    expect(invalid).toEqual([]);
  });
  it('drops and reports malformed values instead of failing', () => {
    const { filters, invalid } = parseFilters(new URLSearchParams('category=nope,research&complexity=impossible&sort=weird&synthetic=maybe&integration=Unknown'), VOCAB);
    expect(filters.category).toEqual(['research']);
    expect(filters.complexity).toEqual([]);
    expect(filters.sort).toBe('discovery');
    expect(filters.synthetic).toBe('hide');
    expect(invalid).toEqual(['category=nope', 'complexity=impossible', 'integration=Unknown', 'sort=weird', 'synthetic=maybe']);
  });
  it('round-trips and omits defaults', () => {
    const f = { ...DEFAULT_FILTERS, q: 'slack', sort: 'relevance' as const, category: ['research', 'ai-agents'], integration: ['Slack'], variants: true };
    const qs = serializeFilters(f);
    expect(qs).toBe('q=slack&category=ai-agents%2Cresearch&integration=Slack&variants=1');
    expect(parseFilters(new URLSearchParams(qs), VOCAB).filters).toMatchObject({ ...f, category: ['ai-agents', 'research'] });
    expect(serializeFilters(DEFAULT_FILTERS)).toBe('');
    expect(libraryHref({ category: ['rag-knowledge'] })).toBe('/library/?category=rag-knowledge');
  });
  it('a query defaults to relevance sort', () => {
    expect(parseFilters(new URLSearchParams('q=rag'), VOCAB).filters.sort).toBe('relevance');
  });
});

describe('data access', () => {
  beforeEach(() => { resetIndexCache(); resetShardCache(); });
  const a = entry({ id: 'wf_3c00000000000001', name: 'A' });
  const b = entry({ id: 'wf_3c00000000000002', name: 'B' });
  const shard = { [shardUrl(a.id)]: { workflows: { [a.id]: a, [b.id]: b } } };

  it('loads the search index and reports timings', async () => {
    const res = await loadIndex(fakeFetch({ [dataUrl('catalog/search-index.json')]: { workflows: RECORDS } }));
    expect(res.records).toHaveLength(RECORDS.length);
    expect(res.timings.parseMs).toBeGreaterThanOrEqual(0);
  });
  it('reports a malformed or missing index as a typed error', async () => {
    await expect(loadIndex(fakeFetch({ [dataUrl('catalog/search-index.json')]: '{oops' }))).rejects.toMatchObject({ kind: 'malformed' });
    resetIndexCache();
    await expect(loadIndex(fakeFetch({}))).rejects.toMatchObject({ kind: 'not-found' });
  });
  it('resolves a workflow via its id-prefix shard, and caches the shard', async () => {
    expect(shardUrl('wf_3c00000000000001')).toBe('/data/catalog/workflows/3c.json');
    const calls: string[] = [];
    const f = fakeFetch(shard, calls);
    expect((await loadEntry(a.id, f)).name).toBe('A');
    expect((await loadEntry(b.id, f)).name).toBe('B');
    expect(calls).toEqual(['/data/catalog/workflows/3c.json']);
  });
  it('distinguishes invalid ids, unknown ids and missing shards', async () => {
    await expect(loadEntry('../../etc/passwd', fakeFetch(shard))).rejects.toMatchObject({ kind: 'invalid-id' });
    await expect(loadEntry('wf_3c0000000000ffff', fakeFetch(shard))).rejects.toMatchObject({ kind: 'not-found' });
    await expect(loadEntry('wf_ab00000000000001', fakeFetch(shard))).rejects.toBeInstanceOf(DataError);
  });
  it('resolves near-duplicate variants and reports missing ones', async () => {
    const res = await loadEntries([a.id, 'wf_3c0000000000ffff', b.id], fakeFetch(shard));
    expect(res.found.map((e) => e.name)).toEqual(['A', 'B']);
    expect(res.missing).toEqual(['wf_3c0000000000ffff']);
  });
  it('serves local JSON only for redistributable workflows, byte-for-byte', async () => {
    const raw = '{\n  "name": "A",\n  "nodes": []\n}\n';
    expect(await loadWorkflowJson(a, fakeFetch({ [dataUrl(a.library_path!)]: raw }))).toBe(raw);
    const co = entry({ id: 'wf_3c00000000000003', name: 'C', redistributable: false });
    await expect(loadWorkflowJson(co, fakeFetch({}))).rejects.toMatchObject({ kind: 'not-found' });
  });
});

describe('JSON actions', () => {
  it('availability: local vs upstream', () => {
    expect(jsonAvailability(entry({ id: 'wf_0000000000000001', name: 'x' }))).toEqual({ kind: 'local', path: 'workflows/library/00/wf_0000000000000001.json' });
    const up = jsonAvailability(entry({ id: 'wf_0000000000000002', name: 'y', redistributable: false }));
    expect(up).toMatchObject({ kind: 'upstream', templateUrl: 'https://n8n.io/workflows/6542', licenseStatus: 'unclear' });
  });
  it('clean deterministic download filenames', () => {
    expect(downloadFilename('YouTube Competitor Research!', 'wf_1')).toBe('youtube-competitor-research.json');
    expect(downloadFilename('Café & Crème — v2', 'wf_1')).toBe('cafe-and-creme-v2.json');
    expect(downloadFilename('🚀🚀', 'wf_0000000000000001')).toBe('wf_0000000000000001.json');
    expect(downloadFilename('a'.repeat(200), 'x').length).toBeLessThanOrEqual(85);
  });
  it('copy uses the clipboard with the exact text', async () => {
    let got = '';
    await copyText('{"a":1}\n', { writeText: async (t: string) => { got = t; } });
    expect(got).toBe('{"a":1}\n');
  });
  it('download produces a JSON blob with the exact text and filename', async () => {
    const clicks: string[] = [];
    const orig = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { clicks.push(this.download); };
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const blob = downloadText('{"a":1}\n', 'a.json');
    HTMLAnchorElement.prototype.click = orig;
    expect(clicks).toEqual(['a.json']);
    expect(blob.type).toBe('application/json');
    const text = new TextDecoder().decode(await blob.arrayBuffer());
    expect(text).toBe('{"a":1}\n');
  });
  it('builds upstream URLs for exact duplicates', () => {
    expect(duplicateSourceUrl('https://github.com/o/r/blob/c/{path}', 'a b/c.json')).toBe('https://github.com/o/r/blob/c/a%20b/c.json');
    expect(duplicateSourceUrl(null, 'x')).toBeNull();
  });
});
