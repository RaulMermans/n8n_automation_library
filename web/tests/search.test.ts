import { describe, it, expect } from 'vitest';
import { DEFAULT_FILTERS, activeFilterCount, facetCounts, prepare, runQuery, tokenize, type Filters } from '@/lib/search';
import { normalizeText } from '../../src/discovery/search-index';
import { RECORDS } from './fixtures';

const P = prepare(RECORDS);
const q = (f: Partial<Filters>) => runQuery(P, { ...DEFAULT_FILTERS, ...f }).results.map((r) => r.id.slice(-1));

describe('tokenizer', () => {
  it('matches the pipeline normalizeText exactly (parity)', () => {
    for (const s of ['Café Crème & the Café', 'Slack → OpenAI (GPT-4o) agent!', 'YouTube_competitor-research v2', 'n8n AI: RAG w/ Qdrant']) {
      expect(tokenize(s).join(' ')).toBe(normalizeText(s));
    }
  });
});

describe('search', () => {
  it('defaults hide synthetic and collapse near-duplicate variants, sorted by discovery', () => {
    expect(q({})).toEqual(['3', '1', '2', '6']);
  });
  it('matches every token by prefix across name, integrations and text', () => {
    expect(q({ q: 'slack agent', sort: 'relevance' })).toEqual(['1']);
    expect(q({ q: 'youtu', sort: 'relevance' })).toEqual(['2']);
    expect(q({ q: 'qdrant', sort: 'relevance' })).toEqual(['3']);
    expect(q({ q: 'cafe', sort: 'relevance' })).toEqual(['6']); // accent-folded
    expect(q({ q: 'nonexistentword' })).toEqual([]);
  });
  it('ranks name matches above description-only matches', () => {
    const r = runQuery(P, { ...DEFAULT_FILTERS, q: 'openai', sort: 'relevance' }).results.map((x) => x.id.slice(-1));
    expect(r).toEqual(['3', '1']); // both via integrations (equal weight) → discovery tie-break
  });
});

describe('filters', () => {
  it('category (OR within facet)', () => expect(q({ category: ['research', 'finance'] })).toEqual(['2', '6']));
  it('complexity', () => expect(q({ complexity: ['expert'] })).toEqual(['3']));
  it('integration (AND across selected)', () => {
    expect(q({ integration: ['OpenAI'] })).toEqual(['3', '1']);
    expect(q({ integration: ['OpenAI', 'Slack'] })).toEqual(['1']);
  });
  it('architecture (AND across selected)', () => expect(q({ architecture: ['ai-agent', 'memory'] })).toEqual(['1']));
  it('combined filters', () => expect(q({ category: ['ai-agents'], complexity: ['advanced'], integration: ['Slack'] })).toEqual(['1']));
  it('downloadable only excludes catalog-only', () => expect(q({ downloadable: true })).not.toContain('3'));
  it('synthetic modes', () => {
    expect(q({ synthetic: 'only' })).toEqual(['4']);
    expect(q({ synthetic: 'show' })).toContain('4');
  });
  it('a group whose representative is filtered out is shown by a matching copy, once', () => {
    expect(q({ downloadable: true })).toEqual(['5', '1', '2', '6']);
    expect(q({ category: ['rag-knowledge'] })).toEqual(['3']);
    expect(facetCounts(P, DEFAULT_FILTERS).category.get('rag-knowledge')).toBe(1);
    expect(facetCounts(P, { ...DEFAULT_FILTERS, variants: true }).category.get('rag-knowledge')).toBe(2);
  });
  it('a group is filed under its representative only, so category counts match the results', () => {
    const moved = prepare(RECORDS.map((r) => (r.id.endsWith('5') ? { ...r, primary_category: 'finance' } : r)));
    const f = { ...DEFAULT_FILTERS, category: ['finance'] };
    expect(runQuery(moved, f).results.map((r) => r.id.slice(-1))).toEqual(['6']);
    expect(facetCounts(moved, f).category.get('finance')).toBe(1);
  });
  it('variants toggle reveals non-representatives', () => expect(q({ variants: true })).toContain('5'));
  it('source and curated', () => {
    expect(q({ source: ['scrapernode'] })).toEqual(['3']);
    expect(q({ curated: true })).toEqual(['6']);
  });
  it('counts active filters', () => expect(activeFilterCount({ ...DEFAULT_FILTERS, category: ['a'], downloadable: true, synthetic: 'show' })).toBe(3));
});

describe('sorting', () => {
  it('complexity, name, and relevance falls back to discovery without a query', () => {
    expect(q({ sort: 'complexity' })).toEqual(['3', '1', '2', '6']);
    expect(q({ sort: 'name' })).toEqual(['6', '3', '1', '2']);
    expect(runQuery(P, { ...DEFAULT_FILTERS, sort: 'relevance' }).sort).toBe('discovery');
  });
  it('is deterministic regardless of input order', () => {
    const rev = prepare([...RECORDS].reverse());
    for (const sort of ['discovery', 'complexity', 'name'] as const) {
      expect(runQuery(rev, { ...DEFAULT_FILTERS, sort }).results.map((r) => r.id)).toEqual(runQuery(P, { ...DEFAULT_FILTERS, sort }).results.map((r) => r.id));
    }
  });
});

describe('facet counts', () => {
  it('count each facet ignoring its own selection but honouring the others', () => {
    const c = facetCounts(P, { ...DEFAULT_FILTERS, category: ['ai-agents'] });
    expect(c.category.get('research')).toBe(1); // own facet ignored
    expect(c.complexity.get('advanced')).toBe(1); // other facet honoured
    expect(c.integration.get('Slack')).toBe(1);
  });
  it('AND facets reflect the current selection (count = results if the value were added)', () => {
    const c = facetCounts(P, { ...DEFAULT_FILTERS, architecture: ['rag'] });
    expect(c.architecture.get('rag')).toBe(1);
    expect(c.architecture.get('ai-agent')).toBe(1);
    expect(c.architecture.get('memory')).toBeUndefined();
    expect(c.integration.get('Qdrant')).toBe(1);
    expect(c.integration.get('Slack')).toBeUndefined();
  });
});
