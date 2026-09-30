import { describe, it, expect } from 'vitest';
import { fixture } from './helpers.js';
import {
  buildGraph, parseGraph, classifyNode, originalPositionsUsable, functionalRawNodes,
  sanitizeNode, looksSecret, scrubUrls, REDACTED, graphSummary, summaryLine, structureOutline, focusComponent,
} from '../src/graph/index.js';
import { analyzeNodeType } from '../src/classifier/vocabulary.js';

const g = (f: string) => buildGraph(fixture(f));

describe('graph parsing', () => {
  it('builds nodes (sticky notes excluded) and main + AI edges', () => {
    const r = g('rag.json');
    expect(r.nodes.map((n) => n.name)).toEqual(['Chat', 'Agent', 'Model', 'Knowledge base', 'Embeddings']);
    expect(r.edges.filter((e) => e.kind === 'main')).toHaveLength(1);
    expect(r.edges.filter((e) => e.kind === 'ai').map((e) => e.connectionType).sort()).toEqual(['ai_embedding', 'ai_languageModel', 'ai_tool']);
    expect(r.nodes.find((n) => n.name === 'Model')!.subNode).toBe(true);
    expect(r.nodes.find((n) => n.name === 'Agent')!.subNode).toBe(false);
    expect(g('graph-secrets.json').stickyNotes).toBe(1);
  });
  it('ids are stable and edges are sorted deterministically', () => {
    expect(JSON.stringify(g('large.json'))).toBe(JSON.stringify(g('large.json')));
    expect(g('large.json').nodes.map((n) => n.id).slice(0, 3)).toEqual(['n0', 'n1', 'n2']);
  });
  it('treats untrusted input safely', () => {
    const r = parseGraph({ nodes: [null, { type: 5 }, { name: 'ok', type: 'n8n-nodes-base.set' }], connections: { ok: 'nonsense', x: { main: 'no' } } });
    expect(r.nodes).toHaveLength(1);
    expect(r.issues.malformed).toBe(4); // 2 nodes + 2 connection groups
    expect(parseGraph('not an object').nodes).toEqual([]);
  });
  it('never draws unresolved connections (id-keyed source, missing target); reports them with a cause', () => {
    const r = parseGraph(fixture('graph-broken.json'));
    expect(r.edges).toHaveLength(0);
    expect(r.issues).toMatchObject({ raw: 2, unresolved: 2, byCause: { 'id-reference': 1, 'missing-target': 1 } });
    expect(r.issues.unresolvedList.map((u) => u.target)).toEqual(['error-handler-xyz', 'Fetch']);
    expect(parseGraph(fixture('rag.json')).issues.unresolved).toBe(0);
  });
  it('duplicate names make connections ambiguous; repeated identical connections collapse', () => {
    const wf = { nodes: [{ name: 'A', type: 'n8n-nodes-base.manualTrigger' }, { name: 'B', type: 'n8n-nodes-base.set' }, { name: 'B', type: 'n8n-nodes-base.set' }],
      connections: { A: { main: [[{ node: 'B' }, { node: 'B' }]] } } };
    const r = parseGraph(wf);
    expect(r.edges).toHaveLength(0); // the target name is shared by two nodes: ambiguous, not guessed
    expect(r.issues.ambiguous).toBe(2);
    expect(r.issues.duplicateNames).toEqual(['B']);
    expect(r.nodes.filter((n) => n.duplicateName)).toHaveLength(2);
    const ok = parseGraph({ ...wf, nodes: wf.nodes.slice(0, 2) });
    expect(ok.edges).toHaveLength(1); // repeated identical connections collapse into one edge
    expect(ok.issues.unresolved).toBe(0);
  });
});

describe('node taxonomy', () => {
  const cls = (t: string) => classifyNode(analyzeNodeType(t));
  it('maps node types to a small set of semantic classes', () => {
    expect(cls('n8n-nodes-base.scheduleTrigger')).toBe('trigger');
    expect(cls('@n8n/n8n-nodes-langchain.agent')).toBe('ai');
    expect(cls('@n8n/n8n-nodes-langchain.vectorStoreQdrant')).toBe('ai');
    expect(cls('n8n-nodes-base.postgres')).toBe('data');
    expect(cls('n8n-nodes-base.googleSheets')).toBe('data');
    expect(cls('n8n-nodes-base.slack')).toBe('communication');
    expect(cls('n8n-nodes-base.gmail')).toBe('communication');
    expect(cls('n8n-nodes-base.wordpress')).toBe('content');
    expect(cls('n8n-nodes-base.if')).toBe('logic');
    expect(cls('n8n-nodes-base.set')).toBe('transform');
    expect(cls('n8n-nodes-base.code')).toBe('code');
    expect(cls('n8n-nodes-base.httpRequest')).toBe('api');
    expect(cls('n8n-nodes-base.hubspot')).toBe('api');
    expect(cls('n8n-nodes-base.executeWorkflow')).toBe('subworkflow');
    expect(cls('n8n-nodes-base.respondToWebhook')).toBe('output');
  });
  it('gives readable role labels', () => {
    const r = g('rag.json');
    expect(r.nodes.map((n) => n.role)).toEqual(['Chat trigger', 'AI Agent', 'OpenAI model', 'Qdrant vector store', 'OpenAI embeddings']);
  });
});

describe('layout', () => {
  it('uses original n8n positions when usable', () => {
    const r = g('graph-secrets.json');
    expect(r.layout).toBe('original');
    expect(r.nodes.map((n) => [n.x, n.y])).toEqual([[0, 0], [250, 0], [500, 0]]);
  });
  it('falls back to a deterministic layered layout when positions are missing or collapsed', () => {
    expect(originalPositionsUsable([[0, 0], [0, 0], [10, 5]])).toBe(false);
    expect(originalPositionsUsable([[0, 0], null])).toBe(false);
    const r = g('graph-loop.json');
    expect(r.layout).toBe('computed');
    const x = Object.fromEntries(r.nodes.map((n) => [n.name, n.x]));
    expect(x.Trigger).toBeLessThan(x.Batches);
    expect(x.Batches).toBeLessThan(x.Work);
    expect(x.Work).toBeLessThan(x.Check);
    expect(x.Check).toBeLessThan(x.Done); // loop back-edge ignored for layering
    expect(JSON.stringify(g('graph-loop.json').nodes)).toBe(JSON.stringify(r.nodes));
  });
  it('places disconnected nodes below the flow and AI sub-nodes under their consumer', () => {
    const r = g('graph-loop.json');
    const orphan = r.nodes.find((n) => n.name === 'Orphan')!;
    expect(orphan.y).toBeGreaterThan(Math.max(...r.nodes.filter((n) => n.name !== 'Orphan').map((n) => n.y)));
    const rag = buildGraph({ ...fixture('rag.json'), nodes: fixture('rag.json').nodes.map((n: object) => ({ ...n, position: undefined })) });
    const agent = rag.nodes.find((n) => n.name === 'Agent')!;
    expect(rag.nodes.find((n) => n.name === 'Model')!.y).toBeGreaterThan(agent.y);
  });
  it('handles large workflows quickly without overlap-check blowups', () => {
    const nodes = Array.from({ length: 700 }, (_, i) => ({ name: `N${i}`, type: 'n8n-nodes-base.set', position: [0, 0] }));
    const connections = Object.fromEntries(nodes.slice(0, -1).map((n, i) => [n.name, { main: [[{ node: `N${i + 1}` }]] }]));
    const t0 = performance.now();
    const r = buildGraph({ nodes, connections });
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(r.layout).toBe('computed');
    expect(new Set(r.nodes.map((n) => `${n.x},${n.y}`)).size).toBe(700);
  });
  it('focus component starts at the first trigger and can be limited', () => {
    const r = g('graph-loop.json');
    expect(focusComponent(r).map((id) => r.nodes.find((n) => n.id === id)!.name)).not.toContain('Orphan');
    expect(focusComponent(r, 2)).toHaveLength(2);
  });
});

describe('sanitisation', () => {
  const nodes = functionalRawNodes(fixture('graph-secrets.json'));
  const api = sanitizeNode(nodes[1] as never);
  const flat = JSON.stringify(api);
  it('never exposes credentials — only their type keys', () => {
    expect(api.credentialTypes).toEqual(['httpHeaderAuth']);
    expect(flat).not.toContain('Raul personal key');
    expect(flat).not.toContain('"42"');
  });
  it('redacts secret-like keys and values, strips URL credentials and query strings', () => {
    for (const secret of ['hunter2', 'SECRET123', 'abcdefghijklmnopqrstuvwxyz0123', 'tok_live_9f8e7d6c5b4a', 'sk-proj-ABCDEFGHIJKLMNOPQRSTUV123456']) expect(flat).not.toContain(secret);
    const v = Object.fromEntries(api.params.map((p) => [p.key, p.value]));
    expect(v.url).toBe('https://api.example.com/v1/items?…');
    expect(v['headerParameters.parameters.Authorization']).toBe(REDACTED);
    expect(v['headerParameters.parameters.Accept']).toBe('application/json');
    expect(v['bodyParameters.parameters.token']).toBe(REDACTED);
    expect(v['bodyParameters.parameters.message']).toBe('expression: {{ $json.text }}');
    expect(v.authentication).toBe('genericCredentialType'); // mode label, not a secret
    expect(api.redacted).toBe(3); // Authorization header, token, sk- value (URL secrets are stripped, not counted)
  });
  it('summarises code instead of showing it', () => {
    const code = sanitizeNode(nodes[2] as never);
    expect(code.params).toEqual([{ key: 'jsCode', value: '2 lines of code (not shown; see JSON)' }]);
    expect(JSON.stringify(code)).not.toContain('sk-live');
  });
  it('detects common secret formats', () => {
    for (const s of ['sk-live-abcdefghijklmnop', 'xoxb-1234567890-abcdefghij', 'ghp_abcdefghijklmnopqrstuvwxyz123456', 'Bearer abc.def.ghijklmnop', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U', 'AIzaSyA1234567890abcdefghijklmnopqrstu'])
      expect(looksSecret(s)).toBe(true);
    for (const s of ['Hello world', 'gpt-4o-mini', '3f2504e0-4f89-11d3-9a0c-0305e82c3301', 'https://example.com/a/very/long/path/that/is/fine']) expect(looksSecret(s)).toBe(false);
    expect(scrubUrls('see https://a:b@x.io/p?q=1#f and http://y.io')).toBe('see https://x.io/p?… and http://y.io');
  });
  it('bounds output size', () => {
    const big = { parameters: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`k${i}`, 'x'.repeat(500)])) };
    const s = sanitizeNode(big);
    expect(s.params.length).toBeLessThanOrEqual(24);
    expect(s.omitted).toBe(36);
    expect(s.params.every((p) => p.value.length <= 140)).toBe(true);
  });
});

describe('graph summary', () => {
  it('reports counts, controlled highlights and a linear flow', () => {
    const s = graphSummary(g('rag.json'));
    expect(s).toMatchObject({ nodes: 5, triggers: ['Chat trigger'], branches: 0, highlights: ['AI agent', 'vector retrieval', 'tool calling'] });
    expect(s.path).toEqual({ kind: 'linear', steps: ['Chat trigger', 'AI Agent'] });
    expect(summaryLine(s)).toBe('5 nodes · 2 integrations · 1 trigger · 0 branches · AI agent + vector retrieval + tool calling');
  });
  it('labels a branching route as the longest path, never as the flow', () => {
    const s = graphSummary(g('multi-integration.json'));
    expect(s.branches).toBe(1);
    expect(s.path!.kind).toBe('longest');
  });
  it('collapses repeated steps and omits the path when nothing is connected', () => {
    const lin = graphSummary(g('large-linear.json'));
    expect(lin.path!.steps).toEqual(['Manual trigger', 'Edit Fields ×69'].map((x, i) => (i ? lin.path!.steps[1] : x)));
    expect(lin.path!.steps[1]).toMatch(/×69$/);
    expect(graphSummary(g('graph-broken.json')).path).toBeNull(); // nothing resolves by name: no fabricated flow
    expect(graphSummary(buildGraph({ nodes: [{ name: 'a', type: 'n8n-nodes-base.set' }], connections: {} })).path).toBeNull();
  });
});

describe('accessible structure outline', () => {
  it('lists steps in order with AI sub-nodes as "uses"', () => {
    const o = structureOutline(g('rag.json'));
    expect(o.flows).toHaveLength(1);
    const steps = o.flows[0].map((i) => (i.kind === 'step' ? i.value : null));
    expect(steps.map((s) => s?.role)).toEqual(['Chat trigger', 'AI Agent']);
    expect(steps[1]!.uses.map((u) => u.role).sort()).toEqual(['OpenAI model', 'Qdrant vector store']);
  });
  it('represents branches with labels and joins for loops', () => {
    const o = structureOutline(g('graph-loop.json'));
    const check = JSON.stringify(o);
    expect(check).toContain('"label":"If true"');
    expect(check).toContain('"label":"If false"');
    expect(o.flows[0].flatMap((i) => (i.kind === 'step' ? i.value.branches : []))[0].items[0]).toMatchObject({ kind: 'join' });
    expect(o.unconnected.map((u) => u.name)).toEqual(['Orphan']);
  });
  it('lists every node of an unconnected workflow', () => {
    const o = structureOutline(g('node-showcase.json'));
    const listed = o.flows.flat().length + o.unconnected.length;
    expect(listed).toBeGreaterThanOrEqual(10);
  });
});
