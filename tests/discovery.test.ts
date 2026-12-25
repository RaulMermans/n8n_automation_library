import { describe, it, expect } from 'vitest';
import { makeEntry, variantOf } from './helpers.js';
import { discoveryScore, isGenericName, CAUTION_PENALTIES, SIGNAL_WEIGHTS, withCaution } from '../src/discovery/score.js';
import { nearDuplicateGroups } from '../src/discovery/near-duplicates.js';
import { fingerprint, isStructuralCopy } from '../src/discovery/fingerprint.js';
import { QUEUES, buildQueue, isQueueEligible } from '../src/discovery/queues.js';
import { toSearchRecord, normalizeText, topicTags } from '../src/discovery/search-index.js';
import { toShards, shardKey, ALL_SHARD_KEYS } from '../src/core/shards.js';
import { applyCurationEdit } from '../src/core/curation.js';
import type { CatalogEntry } from '../src/core/catalog.js';

const finalize = (entries: CatalogEntry[]) => {
  const nd = nearDuplicateGroups(entries);
  for (const e of entries) {
    const info = nd.get(e.id);
    if (!info) continue;
    e.near_duplicate = info;
    if (!info.is_representative) e.discovery = withCaution(e.discovery, 'near-duplicate', e.classification.complexity);
  }
  return entries;
};

describe('discovery scoring', () => {
  it('agentic workflow gets agentic + tool signals', () => {
    const d = makeEntry('ai-agent.json').discovery;
    expect(d.signals).toEqual(expect.arrayContaining(['agentic', 'tool-calling', 'multi-integration', 'described']));
    expect(d.cautions).toEqual([]);
  });
  it('RAG workflow gets rag-system', () => expect(makeEntry('rag.json').discovery.signals).toContain('rag-system'));
  it('MCP is detected', () => expect(makeEntry('large.json').discovery.signals).toContain('mcp-enabled'));
  it('memory-enabled workflow', () => expect(makeEntry('memory.json').discovery.signals).toContain('memory-enabled'));
  it('score is exactly Σ weights + band − Σ penalties, clamped', () => {
    const e = makeEntry('rag.json');
    const band = { beginner: 0, intermediate: 6, advanced: 12, expert: 10 }[e.classification.complexity];
    const expected = band + e.discovery.signals.reduce((a, s) => a + SIGNAL_WEIGHTS[s], 0) - e.discovery.cautions.reduce((a, c) => a + CAUTION_PENALTIES[c], 0);
    expect(e.discovery.score).toBe(Math.max(0, Math.min(100, expected)));
    expect(discoveryScore(['agentic'], ['synthetic'], 'beginner')).toBe(0);
    expect(discoveryScore(Object.keys(SIGNAL_WEIGHTS) as any, [], 'advanced')).toBe(100);
  });
  it('compact sophisticated workflow outranks a large but trivial one', () => {
    const compact = makeEntry('rag.json');
    const linear = makeEntry('large-linear.json');
    expect(linear.metrics.nodes).toBeGreaterThan(60);
    expect(compact.metrics.nodes).toBeLessThan(10);
    expect(linear.discovery.cautions).toContain('unusually-large');
    expect(compact.discovery.score).toBeGreaterThan(linear.discovery.score);
  });
  it('node showcases (mostly unconnected) are cautioned as disconnected reference showcases', () => {
    const s = makeEntry('node-showcase.json');
    expect(s.importability_status).toBe('reference-showcase');
    expect(s.discovery.cautions).toContain('disconnected');
    expect(s.discovery.score).toBeLessThan(makeEntry('ai-agent.json').discovery.score);
  });
  it('workflows with ≥ 2 nodes and no connections are cautioned', () => {
    const wf = { name: 'Stripped', nodes: ['manualTrigger', 'set', 'noOp'].map((t, i) => ({ name: `n${i}`, type: `n8n-nodes-base.${t}`, parameters: {} })), connections: {} };
    expect(makeEntry(wf).discovery.cautions).toContain('disconnected');
    expect(makeEntry('basic.json').discovery.cautions).not.toContain('disconnected');
  });
  it('synthetic penalty', () => {
    const real = makeEntry('ai-agent.json');
    const syn = makeEntry('ai-agent.json', { synthetic: true });
    expect(syn.discovery.cautions).toContain('synthetic');
    expect(real.discovery.score - syn.discovery.score).toBe(Math.min(real.discovery.score, CAUTION_PENALTIES.synthetic));
  });
  it('trivial workflows get very-small', () => expect(makeEntry('basic.json').discovery.cautions).toContain('very-small'));
  it('generic-name caution', () => {
    expect(isGenericName('Set Workflow', 'workflow')).toBe(true);
    expect(isGenericName('My workflow 3', 'workflow')).toBe(true);
    expect(isGenericName('A workflow with the Twilio node', 'workflow')).toBe(true);
    expect(isGenericName('Form data to google sheets 3', 'filename')).toBe(true);
    expect(isGenericName('Form data to google sheets 3', 'workflow')).toBe(false);
    expect(isGenericName('Chat with your docs', 'workflow')).toBe(false);
    expect(makeEntry('basic.json', { name: 'Slack Workflow' }).discovery.cautions).toContain('generic-name');
  });
  it('sparse-metadata and catalog-only cautions', () => {
    const e = makeEntry('basic.json', { description: null, nameOrigin: 'filename', redistributable: false });
    expect(e.discovery.cautions).toEqual(expect.arrayContaining(['sparse-metadata', 'catalog-only']));
  });
  it('is deterministic', () => {
    expect(JSON.stringify(makeEntry('large.json').discovery)).toBe(JSON.stringify(makeEntry('large.json').discovery));
  });
});

describe('near-duplicates', () => {
  it('prefers non-synthetic, then redistributable, then richer metadata', () => {
    const syn = makeEntry(variantOf('rag.json', 'a'), { synthetic: true });
    const catOnly = makeEntry(variantOf('rag.json', 'b'), { redistributable: false });
    const sparse = makeEntry(variantOf('rag.json', 'c'), { description: null });
    const rich = makeEntry(variantOf('rag.json', 'd'));
    const group = finalize([syn, catOnly, sparse, rich]);
    expect(new Set(group.map((e) => e.near_duplicate!.group_id)).size).toBe(1);
    expect(group.every((e) => e.near_duplicate!.representative_id === rich.id)).toBe(true);
    expect(rich.near_duplicate!.is_representative).toBe(true);
    expect(rich.discovery.cautions).not.toContain('near-duplicate');
    for (const v of [syn, catOnly, sparse]) expect(v.discovery.cautions).toContain('near-duplicate');
    expect(rich.near_duplicate!.variant_ids.sort()).toEqual([syn.id, catOnly.id, sparse.id].sort());
  });
  it('prefers a clearer name when metadata is equal', () => {
    const generic = makeEntry(variantOf('rag.json', 'e'), { name: 'Rag Workflow' });
    const clear = makeEntry(variantOf('rag.json', 'f'), { name: 'Docs assistant' });
    finalize([generic, clear]);
    expect(clear.near_duplicate!.is_representative).toBe(true);
  });
  it('singletons have no group', () => {
    const [a] = finalize([makeEntry('basic.json')]);
    expect(a.near_duplicate).toBeNull();
  });
});

describe('queues', () => {
  const corpus = () => finalize([
    makeEntry('rag.json'),
    makeEntry(variantOf('rag.json', '1')), makeEntry(variantOf('rag.json', '2')), makeEntry(variantOf('rag.json', '3')),
    makeEntry('ai-agent.json'), makeEntry('memory.json'), makeEntry('large.json'), makeEntry('basic.json'),
    makeEntry('ai-agent.json', { synthetic: true, name: 'Synthetic agent' }),
  ]);
  const top = QUEUES.find((q) => q.id === 'top-overall')!;

  it('suppress near-duplicate variants (one representative per group)', () => {
    const q = buildQueue(top, corpus());
    const groups = q.candidates.map((c) => c.id).filter((id, _, all) => all.includes(id));
    expect(q.suppressed_near_duplicates).toBe(3);
    expect(q.candidates.filter((c) => c.near_duplicate_count === 4)).toHaveLength(1);
    expect(new Set(groups).size).toBe(groups.length);
  });
  it('rank by discovery score, then complexity, then id', () => {
    const q = buildQueue(top, corpus());
    for (let i = 1; i < q.candidates.length; i++) expect(q.candidates[i - 1].discovery_score).toBeGreaterThanOrEqual(q.candidates[i].discovery_score);
    expect(q.candidates[0].name).toBe('Enterprise support orchestrator');
  });
  it('exclude already-curated workflows and never modify curation', () => {
    const entries = corpus();
    const target = entries.find((e) => e.name === 'Enterprise support orchestrator')!;
    target.curation = { ...target.curation, status: 'featured', featured: true };
    const before = JSON.stringify(entries.map((e) => e.curation));
    const q = buildQueue(top, entries);
    expect(q.candidates.some((c) => c.id === target.id)).toBe(false);
    expect(isQueueEligible(target)).toBe(false);
    expect(JSON.stringify(entries.map((e) => e.curation))).toBe(before);
  });
  it('are deterministic regardless of input order', () => {
    const a = corpus();
    const b = [...corpus()].reverse();
    for (const def of QUEUES) expect(JSON.stringify(buildQueue(def, a))).toBe(JSON.stringify(buildQueue(def, b)));
  });
  it('synthetic workflows rank below their real counterparts', () => {
    const q = buildQueue(top, corpus());
    const real = q.candidates.find((c) => c.name === 'Inbox assistant agent');
    const syn = q.candidates.find((c) => c.name === 'Synthetic agent');
    if (syn) expect(real!.rank).toBeLessThan(syn.rank);
  });
});

describe('search index projection', () => {
  it('keeps browse fields, drops heavy provenance', () => {
    const [e] = finalize([makeEntry('large.json')]);
    const r = toSearchRecord(e) as unknown as Record<string, unknown>;
    expect(Object.keys(r)).toEqual(['id', 'name', 'description', 'primary_category', 'secondary_categories', 'complexity', 'complexity_score', 'discovery_score', 'integrations', 'architecture', 'triggers', 'tags', 'discovery_signals', 'discovery_cautions', 'source_id', 'license_status', 'synthetic', 'redistributable', 'near_duplicate_group_id', 'near_duplicate_count', 'near_duplicate_representative', 'curation_status', 'featured', 'search_text', 'health', 'importability']);
    for (const k of ['provenance', 'metrics', 'category_scores', 'content_hash', 'library_path']) expect(r).not.toHaveProperty(k);
    expect(r.near_duplicate_count).toBe(0);
    expect(r.near_duplicate_representative).toBe(true);
  });
  it('tags exclude those already expressed as integrations/architecture/triggers', () => {
    const e = makeEntry('large.json');
    const t = topicTags(e);
    for (const x of ['rag', 'google-sheets', 'http-api', 'scheduled', 'webhook']) expect(t).not.toContain(x);
  });
  it('search text is normalized, deduplicated and folded', () => {
    expect(normalizeText('Café Crème & the Café', 'CRM')).toBe('cafe creme crm');
  });
  it('truncates long descriptions', () => {
    const e = makeEntry('basic.json', { description: 'x'.repeat(500) });
    expect(toSearchRecord(e).description!.length).toBeLessThanOrEqual(160);
  });
});

describe('metadata sharding', () => {
  it('places every workflow in exactly one shard, keyed by id prefix, sorted', () => {
    const entries = ['basic.json', 'rag.json', 'ai-agent.json', 'large.json', 'memory.json'].map((f) => makeEntry(f));
    const shards = toShards([...entries].reverse(), '1.1.0');
    expect([...shards.keys()]).toEqual(ALL_SHARD_KEYS);
    let total = 0;
    for (const [k, s] of shards) {
      total += s.count;
      expect(Object.keys(s.workflows)).toEqual(Object.keys(s.workflows).sort());
      for (const id of Object.keys(s.workflows)) expect(shardKey(id)).toBe(k);
    }
    expect(total).toBe(entries.length);
  });
});

describe('curation edits', () => {
  it('store only non-default fields, sorted, and support clearing', () => {
    let m = applyCurationEdit({}, 'wf_bbbbbbbbbbbbbbbb', { status: 'recommended', quality_score: 8 });
    m = applyCurationEdit(m, 'wf_aaaaaaaaaaaaaaaa', { featured: true, why_saved: 'Great' });
    expect(Object.keys(m)).toEqual(['wf_aaaaaaaaaaaaaaaa', 'wf_bbbbbbbbbbbbbbbb']);
    expect(m.wf_bbbbbbbbbbbbbbbb).toEqual({ status: 'recommended', quality_score: 8 });
    m = applyCurationEdit(m, 'wf_bbbbbbbbbbbbbbbb', { quality_score: null });
    expect(m.wf_bbbbbbbbbbbbbbbb).toEqual({ status: 'recommended' });
    m = applyCurationEdit(m, 'wf_aaaaaaaaaaaaaaaa', { clear: true });
    expect(m).not.toHaveProperty('wf_aaaaaaaaaaaaaaaa');
  });
});

describe('structural copies (fingerprint)', () => {
  const text = 'summarize every incoming support message for the weekly report and send urgent topics directly';
  const node = (name: string, type: string, parameters: unknown, id = name) => ({ id, name, type: `n8n-nodes-base.${type}`, typeVersion: 1, position: [0, 0], parameters });
  const base = { nodes: [node('In', 'webhook', { path: 'support' }), node('Post', 'slack', { text })], connections: { In: { main: [[{ node: 'Post', type: 'main', index: 0 }]] } } };
  const damaged = { nodes: [node('a1', 'webhook', { path: 'support' }), node('b2', 'slack', { text }), node('Stop', 'stopAndError', {}, 'error-handler-1')], connections: { x: { main: [[{ node: 'y', type: 'main', index: 0 }]] } } };
  const other = { nodes: [node('In', 'webhook', { path: 'orders' }), node('Post', 'slack', { text: 'new paid order received from shop please pack items quickly before courier arrives today' })], connections: base.connections };

  it('matches renamed / rewired / error-handler-injected copies, not different settings or tiny workflows', () => {
    expect(isStructuralCopy(fingerprint(base), fingerprint(damaged))).toBe(true);
    expect(isStructuralCopy(fingerprint(base), fingerprint(other))).toBe(false);
    const tiny = { nodes: [node('In', 'webhook', {}), node('Post', 'slack', {})] };
    expect(isStructuralCopy(fingerprint(tiny), fingerprint(tiny))).toBe(false);
  });
  it('groups them only with fingerprints, and the intact copy represents the group', () => {
    const a = makeEntry(base, { redistributable: false }), b = makeEntry(damaged), c = makeEntry(other);
    expect(b.importability_status).toBe('structurally-broken');
    expect(nearDuplicateGroups([a, b, c]).size).toBe(0);
    const g = nearDuplicateGroups([a, b, c], new Map([[a.id, fingerprint(base)], [b.id, fingerprint(damaged)], [c.id, fingerprint(other)]]));
    expect([...g.keys()].sort()).toEqual([a.id, b.id].sort());
    expect(g.get(b.id)!.representative_id).toBe(a.id);
  });
});
