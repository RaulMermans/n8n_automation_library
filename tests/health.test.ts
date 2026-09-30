/** Sprint 5: connection resolution, graph-derived metrics, workflow health, importability and their effects. */
import { describe, it, expect } from 'vitest';
import { fixture, makeEntry } from './helpers.js';
import { resolveConnections, connectivityMetrics } from '../src/graph/connectivity.js';
import { assessHealth, importabilityOf, statusFromMetrics, nodeTypeMismatchPairs, hasBatchRewriteSignature } from '../src/graph/health.js';
import { buildGraph, graphSummary } from '../src/graph/index.js';
import { CAUTION_PENALTIES } from '../src/discovery/score.js';
import { buildReviewPack, packEligible } from '../src/discovery/review-pack.js';
import { isQueueEligible } from '../src/discovery/queues.js';
import { validateEntries } from '../src/core/check.js';
import { extractFeatures } from '../src/classifier/features.js';

type N = { name: string; type: string; id?: string; notes?: string };
const n = (name: string, type: string, extra: Partial<N> = {}): N => ({ name, type: type.includes('.') ? type : `n8n-nodes-base.${type}`, ...extra });
const to = (...names: string[]) => [names.map((node) => ({ node, type: 'main', index: 0 }))];
const wf = (nodes: N[], connections: Record<string, unknown>) => ({ name: 'T', nodes, connections });
const health = (w: unknown) => assessHealth(w, 'library-file');

const linear = wf([n('Start', 'manualTrigger'), n('Fetch', 'httpRequest'), n('Save', 'googleSheets')], { Start: { main: to('Fetch') }, Fetch: { main: to('Save') } });

describe('connection resolution (n8n semantics: by unique node name only)', () => {
  it('healthy connected workflow', () => {
    const h = health(linear);
    expect(h).toMatchObject({ status: 'healthy', score: 100, issues: [] });
    expect(h.metrics).toMatchObject({ raw_connections: 2, resolved_connections: 2, unresolved_connections: 0, connected_nodes: 3, disconnected_nodes: 0, connected_components: 1, trigger_connected_nodes: 3 });
    expect(importabilityOf(h)).toBe('likely-importable');
  });

  it('raw vs resolved counts: raw = resolved + unresolved + repeated', () => {
    const w = wf(linear.nodes, { Start: { main: [[{ node: 'Fetch' }, { node: 'Fetch' }, { node: 'Ghost' }]] }, Fetch: { main: to('Save') } });
    const m = connectivityMetrics(resolveConnections(w));
    expect(m).toMatchObject({ raw_connections: 4, resolved_connections: 2, unresolved_connections: 1, repeated_connections: 1, unresolved_by_cause: { 'missing-target': 1 } });
    // the classifier's metrics are the same resolved numbers (old `connections` = raw)
    const f = extractFeatures({ workflow: w as never, name: 'x' });
    expect(f.metrics).toMatchObject({ connections: 2, raw_connections: 4, unresolved_connections: 1 });
  });

  it('partially unresolved workflow is degraded, not broken', () => {
    const w = wf([...linear.nodes, n('Notify', 'slack')], { Start: { main: to('Fetch') }, Fetch: { main: to('Save') }, Save: { main: to('Notify') }, Notify: { main: to('Missing') } });
    const h = health(w);
    expect(h.status).toBe('degraded');
    expect(h.issues[0]).toMatchObject({ code: 'unresolved-connections', severity: 'warning', count: 1 });
    expect(importabilityOf(h)).toBe('structurally-degraded');
    expect(h.score).toBe(75);
  });

  it('fully broken workflow: nothing resolves', () => {
    const h = health(wf(linear.nodes, { Start: { main: to('Nope') }, Fetch: { main: to('Neither') } }));
    expect(h.status).toBe('broken');
    expect(h.metrics.resolved_connections).toBe(0);
    expect(h.issues[0]).toMatchObject({ code: 'unresolved-connections', severity: 'critical', count: 2 });
    expect(importabilityOf(h)).toBe('structurally-broken');
    expect(h.score).toBe(0);
  });

  it('ID-vs-name mismatch is unresolved (n8n resolves by name), never silently accepted', () => {
    const w = wf([n('Start', 'manualTrigger', { id: 'u-1' }), n('Fetch', 'httpRequest', { id: 'u-2' })], { 'u-1': { main: to('Fetch') } });
    const c = resolveConnections(w);
    expect(c.resolved).toHaveLength(0);
    expect(c.unresolved).toEqual([{ source: 'u-1', target: 'Fetch', type: 'main', output: 0, cause: 'id-reference' }]);
    expect(health(w).status).toBe('broken');
    const t = resolveConnections(wf(w.nodes, { Start: { main: to('u-2') } }));
    expect(t.unresolved[0].cause).toBe('id-reference');
  });

  it('empty-connections workflow is disconnected → reference showcase; with a batch-rewrite signature → structurally broken', () => {
    const w = wf([n('A', 'manualTrigger'), n('B', 'set'), n('C', 'noOp')], {});
    const h = health(w);
    expect(h.status).toBe('disconnected');
    expect(h.issues.map((i) => i.code)).toContain('empty-connections');
    expect(importabilityOf(h)).toBe('reference-showcase');
    const stripped = health(fixture('health-batch-empty.json'));
    expect(stripped.status).toBe('disconnected');
    expect(importabilityOf(stripped)).toBe('structurally-broken');
  });

  it('disconnected reference sheet: many nodes, little connectivity', () => {
    const h = health(fixture('node-showcase.json'));
    expect(h.status).toBe('disconnected');
    expect(h.metrics.connected_nodes / h.metrics.nodes).toBeLessThan(0.5);
    expect(importabilityOf(h)).toBe('reference-showcase');
  });

  it('duplicate names without affected edges: healthy, reported as info', () => {
    const w = wf([...linear.nodes, n('Note', 'noOp'), n('Note', 'noOp')], { Start: { main: to('Fetch') }, Fetch: { main: to('Save') }, Save: { main: to('Note') } });
    const h = health(w);
    // "Note" is shared, so Save → Note is ambiguous; drop that edge to test the no-edge case
    expect(h.issues.find((i) => i.code === 'ambiguous-node-names')).toMatchObject({ names: ['Note'] });
    const h2 = health(wf([...linear.nodes, n('Dup', 'noOp'), n('Dup', 'noOp')], linear.connections));
    expect(h2.issues.find((i) => i.code === 'duplicate-node-names')).toMatchObject({ severity: 'info', count: 1, names: ['Dup'] });
    expect(h2.issues.some((i) => i.code === 'ambiguous-node-names')).toBe(false);
  });

  it('duplicate-name ambiguous edges are never resolved to either node', () => {
    const w = fixture('health-duplicate-names.json');
    const c = resolveConnections(w);
    expect(c.duplicateNames).toEqual(['Function']);
    expect(c.unresolved.map((u) => `${u.source}->${u.target}:${u.cause}`)).toEqual(['Function->Notion Update:ambiguous-name', 'Webhook->Function:ambiguous-name']);
    const h = health(w);
    expect(h.status).toBe('broken'); // 2 of 3 connection entries are ambiguous
    expect(h.issues.find((i) => i.code === 'ambiguous-node-names')).toMatchObject({ count: 2, names: ['Function'] });
    expect(buildGraph(w).edges).toHaveLength(1); // only Notion Update → Report is drawn
  });

  it('multi-component workflow with multiple triggers stays healthy', () => {
    const w = wf([n('Cron', 'scheduleTrigger'), n('A', 'set'), n('Hook', 'webhook'), n('B', 'set')], { Cron: { main: to('A') }, Hook: { main: to('B') } });
    const h = health(w);
    expect(h.status).toBe('healthy');
    expect(h.metrics).toMatchObject({ connected_components: 2, largest_component: 2, triggers: 2, trigger_connected_nodes: 4 });
  });

  it('loops: self-loops are not branches; a loop back is fine', () => {
    const w = fixture('graph-loop.json');
    const m = connectivityMetrics(resolveConnections(w));
    expect(m.unresolved_connections).toBe(0);
    const self = connectivityMetrics(resolveConnections(wf([n('S', 'manualTrigger'), n('Loop', 'splitInBatches'), n('Do', 'set')], { S: { main: to('Loop') }, Loop: { main: [[{ node: 'Loop' }, { node: 'Do' }]] }, Do: { main: to('Loop') } })));
    expect(self.branches).toBe(0);
    expect(graphSummary(buildGraph(w)).branches).toBe(m.branches);
  });

  it('orphan AI helper: recorded; degrades only past the documented threshold', () => {
    const agent = wf([n('Chat', '@n8n/n8n-nodes-langchain.chatTrigger'), n('Agent', '@n8n/n8n-nodes-langchain.agent'), n('Model', '@n8n/n8n-nodes-langchain.lmChatOpenAi'), n('Reply', 'set'), n('Log', 'set'), n('Out', 'set')],
      { Chat: { main: to('Agent') }, Agent: { main: to('Reply') }, Reply: { main: to('Log') }, Log: { main: to('Out') } });
    const h = health(agent); // 1 of 6 orphaned (the model) → info
    expect(h.status).toBe('healthy');
    expect(h.issues.find((i) => i.code === 'orphan-nodes')).toMatchObject({ severity: 'info', count: 1 });
    const h2 = health(wf(agent.nodes.slice(0, 4), { Chat: { main: to('Agent') }, Agent: { main: to('Reply') } })); // 1 of 4 → 25 % > 20 %
    expect(h2.status).toBe('degraded');
    expect(h2.issues.find((i) => i.code === 'orphan-nodes')).toMatchObject({ severity: 'warning' });
  });

  it('branch recomputation ignores unresolved targets (inflated pre-2.0.0 counts)', () => {
    const w = fixture('health-batch-rewrite.json');
    const m = connectivityMetrics(resolveConnections(w));
    expect(m.branches).toBe(0);
    expect(m.raw_connections).toBe(3);
    const f = extractFeatures({ workflow: w, name: 'x' });
    expect(f.metrics.branches).toBe(0);
    expect(f.metrics.connections).toBe(0);
  });

  it('batch-rewritten export: signature, id-keyed sources, missing targets and node-type mismatches are all visible', () => {
    const w = fixture('health-batch-rewrite.json');
    expect(hasBatchRewriteSignature(w)).toBe(true);
    expect(hasBatchRewriteSignature(linear)).toBe(false);
    expect(nodeTypeMismatchPairs(w)).toEqual(['chatTrigger → noOp', 'agent → noOp', 'lmChatOpenAi → noOp']);
    const h = health(w);
    expect(h.status).toBe('broken');
    expect(h.metrics.unresolved_by_cause).toEqual({ 'id-reference': 3 });
    expect(h.issues.map((i) => i.code)).toEqual(['unresolved-connections', 'node-type-mismatch', 'batch-rewritten-export', 'no-trigger']);
    expect(w.nodes.map((x: { type: string }) => x.type)).toContain('n8n-nodes-base.noOp'); // file untouched
  });

  it('malformed structure is counted, never thrown', () => {
    const h = health({ nodes: [n('A', 'manualTrigger'), n('B', 'set'), n('C', 'set'), null], connections: { A: { main: [[{ node: 'B' }, 'junk']] }, B: { main: to('C') }, Z: 'x' } });
    expect(h.metrics.malformed).toBe(3);
    expect(h.status).toBe('degraded');
    expect(health({ nodes: [], connections: {} }).status).toBe('unknown');
    expect(importabilityOf(health('nonsense'))).toBe('unknown');
  });

  it('status is a pure function of the metrics (validation re-derives it)', () => {
    for (const w of [linear, fixture('rag.json'), fixture('health-batch-rewrite.json'), fixture('node-showcase.json'), fixture('health-duplicate-names.json')]) {
      const h = health(w);
      expect(statusFromMetrics(h.metrics)).toBe(h.status);
    }
  });

  it('is deterministic', () => {
    expect(JSON.stringify(health(fixture('large.json')))).toBe(JSON.stringify(health(fixture('large.json'))));
  });
});

describe('effects of structural health', () => {
  it('discovery: structural cautions by severity; affected workflows stay in the catalog', () => {
    const ok = makeEntry(linear);
    const broken = makeEntry(fixture('health-batch-rewrite.json'));
    const showcase = makeEntry(fixture('node-showcase.json'));
    const degraded = makeEntry(wf([...linear.nodes, n('Notify', 'slack')], { Start: { main: to('Fetch') }, Fetch: { main: to('Save') }, Save: { main: to('Notify') }, Notify: { main: to('Missing') } }));
    expect(ok.discovery.cautions.filter((c) => ['structurally-broken', 'disconnected', 'structurally-degraded'].includes(c))).toEqual([]);
    expect(broken.discovery.cautions).toContain('structurally-broken');
    expect(showcase.discovery.cautions).toContain('disconnected');
    expect(degraded.discovery.cautions).toContain('structurally-degraded');
    expect(CAUTION_PENALTIES['structurally-broken']).toBeGreaterThan(CAUTION_PENALTIES.disconnected);
    expect(CAUTION_PENALTIES.disconnected).toBeGreaterThan(CAUTION_PENALTIES['structurally-degraded']);
    // ceilings: unwired or unresolvable structure never ranks on the strength of its (unwired) architecture
    expect(broken.discovery.score).toBeLessThanOrEqual(15);
    expect(showcase.discovery.score).toBeLessThanOrEqual(25);
    const amb = makeEntry(fixture('health-duplicate-names.json'));
    expect(amb.discovery.cautions).toEqual(expect.arrayContaining(['structurally-broken', 'ambiguous-node-names']));
  });

  it('queues and the review pack exclude structurally broken workflows and reference showcases', () => {
    const broken = makeEntry(fixture('health-batch-rewrite.json'), { name: 'Broken agent' });
    const showcase = makeEntry(fixture('node-showcase.json'));
    for (const e of [broken, showcase]) {
      expect(isQueueEligible(e)).toBe(false);
      expect(packEligible(e)).toBe(false);
    }
    const pack = buildReviewPack([broken, showcase, makeEntry('ai-agent.json'), makeEntry('rag.json')]);
    expect(pack.candidates.map((c) => c.importability)).toEqual(pack.candidates.map(() => 'likely-importable'));
    expect(pack.candidates.some((c) => c.id === broken.id)).toBe(false);
  });

  it('review pack prefers likely-importable over structurally-degraded candidates', () => {
    const good = makeEntry('ai-agent.json', { name: 'Good agent' });
    const w = structuredClone(fixture('ai-agent.json'));
    const [first] = Object.keys(w.connections);
    w.connections[first].main[0].push({ node: 'Missing', type: 'main', index: 0 });
    const degraded = makeEntry(w, { name: 'Degraded agent' });
    expect(degraded.importability_status).toBe('structurally-degraded');
    degraded.discovery.score = good.discovery.score + 20; // even a higher-ranked degraded one comes second
    const pack = buildReviewPack([degraded, good]);
    const eligible = pack.candidates.map((c) => c.name);
    if (eligible.length === 2) expect(eligible).toEqual(['Good agent', 'Degraded agent']);
    else expect(eligible[0]).toBe('Good agent');
  });

  it('validation catches health that does not follow the rules or disagrees with metrics', () => {
    const e = makeEntry(linear);
    expect(validateEntries([e])).toEqual([]);
    const tampered = structuredClone(e);
    tampered.workflow_health.status = 'broken';
    expect(validateEntries([tampered]).join()).toMatch(/health status does not follow the rules/);
    const inflated = structuredClone(e);
    inflated.metrics.connections = 9;
    expect(validateEntries([inflated]).join()).toMatch(/metrics disagree with workflow_health/);
    const wrongImport = structuredClone(e);
    wrongImport.importability_status = 'structurally-broken';
    expect(validateEntries([wrongImport]).join()).toMatch(/importability does not follow the rules/);
  });
});
