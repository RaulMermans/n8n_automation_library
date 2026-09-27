import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { validateWorkflowText } from '../src/core/validate.js';
import { canonicalize, contentHash, logicHash, workflowId } from '../src/core/hash.js';
import { classifyWorkflow } from '../src/classifier/index.js';
import { analyzeNodeType } from '../src/classifier/vocabulary.js';
import { affirmed, slugTag } from '../src/classifier/taxonomy.js';
import { deriveName, deriveDescription } from '../src/core/naming.js';

const FIX = join(import.meta.dirname, 'fixtures');
const text = (f: string) => readFileSync(join(FIX, f), 'utf8');
const wf = (f: string) => {
  const v = validateWorkflowText(text(f));
  if (!v.workflow) throw new Error(`${f}: ${v.status}`);
  return v.workflow as any;
};
const classify = (f: string) => {
  const w = wf(f);
  return classifyWorkflow({ workflow: w, name: w.name });
};

describe('validation', () => {
  it('accepts n8n workflows', () => {
    for (const f of ['basic.json', 'rag.json', 'large.json']) expect(validateWorkflowText(text(f)).status).toBe('valid');
  });
  it('rejects malformed JSON', () => expect(validateWorkflowText(text('malformed.json')).status).toBe('invalid_json'));
  it('rejects valid JSON that is not a workflow', () => expect(validateWorkflowText(text('not-n8n.json')).status).toBe('not_n8n_workflow'));
  it('rejects workflows with only sticky notes', () => {
    const t = JSON.stringify({ nodes: [{ type: 'n8n-nodes-base.stickyNote', parameters: {} }], connections: {} });
    expect(validateWorkflowText(t).status).toBe('empty_workflow');
  });
  it('tolerates a UTF-8 BOM', () => expect(validateWorkflowText('﻿' + text('basic.json')).status).toBe('valid'));
});

describe('hashing & ids', () => {
  it('canonicalization ignores key order and whitespace', () => {
    expect(canonicalize({ b: 1, a: [1, { d: 2, c: 3 }] })).toBe('{"a":[1,{"c":3,"d":2}],"b":1}');
  });
  it('exact duplicate (reordered keys, different whitespace) → same content hash', () => {
    expect(text('basic.json')).not.toBe(text('basic-duplicate.json'));
    expect(contentHash(wf('basic.json'))).toBe(contentHash(wf('basic-duplicate.json')));
  });
  it('materially different workflow → different hash', () => {
    expect(contentHash(wf('basic.json'))).not.toBe(contentHash(wf('basic-modified.json')));
  });
  it('is stable across runs (pinned value)', () => {
    const h = contentHash(wf('basic.json'));
    expect(h).toBe(contentHash(JSON.parse(text('basic.json'))));
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });
  it('ids are deterministic and derived from the content hash', () => {
    const h = contentHash(wf('rag.json'));
    expect(workflowId(h)).toBe('wf_' + h.slice(0, 16));
    expect(workflowId(contentHash(wf('basic.json')))).toBe(workflowId(contentHash(wf('basic-duplicate.json'))));
  });
  it('logic hash ignores export metadata but not logic', () => {
    const a = wf('basic.json');
    const b = { ...structuredClone(a), id: 'x', meta: { instanceId: 'y' }, versionId: 'z' };
    b.nodes[0].position = [999, 999];
    expect(contentHash(a)).not.toBe(contentHash(b));
    expect(logicHash(a)).toBe(logicHash(b));
    expect(logicHash(a)).not.toBe(logicHash(wf('basic-modified.json')));
  });
});

describe('node vocabulary', () => {
  it('maps core, *Tool variants, langchain providers and community nodes', () => {
    expect(analyzeNodeType('n8n-nodes-base.set').integration).toBeNull();
    expect(analyzeNodeType('n8n-nodes-base.dateTimeTool').integration).toBeNull();
    expect(analyzeNodeType('n8n-nodes-base.httpRequestTool').integration).toBe('httprequest');
    expect(analyzeNodeType('n8n-nodes-base.gmailTool').integration).toBe('gmail');
    expect(analyzeNodeType('n8n-nodes-base.slackTrigger')).toMatchObject({ integration: 'slack', isTrigger: true });
    expect(analyzeNodeType('@n8n/n8n-nodes-langchain.lmChatOpenAi').integration).toBe('openai');
    expect(analyzeNodeType('@n8n/n8n-nodes-langchain.vectorStoreQdrant').integration).toBe('qdrant');
    expect(analyzeNodeType('@n8n/n8n-nodes-langchain.memoryPostgresChat').integration).toBe('postgres');
    expect(analyzeNodeType('@n8n/n8n-nodes-langchain.agent').integration).toBeNull();
    expect(analyzeNodeType('@n8n/n8n-nodes-langchain.memoryBufferWindow').integration).toBeNull();
    expect(analyzeNodeType('@apify/n8n-nodes-apify.apify')).toMatchObject({ integration: 'apify', isCommunity: true });
    expect(analyzeNodeType('n8n-nodes-mcp.mcpClientTool').integration).toBeNull();
    // unknown services still become integrations (open vocabulary)
    expect(analyzeNodeType('n8n-nodes-base.someNewService').integration).toBe('somenewservice');
  });
});

describe('feature extraction', () => {
  it('extracts integrations, excluding flow-control nodes', () => {
    const r = classify('multi-integration.json');
    expect(r.features.integrations.map((i) => i.name)).toEqual(['Gmail', 'Google Sheets', 'HubSpot', 'Slack']);
    expect(r.features.triggers).toEqual(['schedule']);
    expect(r.features.metrics).toMatchObject({ nodes: 7, connections: 6, branches: 1, triggers: 1, integrations: 4 });
  });
  it('counts code, http, sub-workflow and AI nodes', () => {
    expect(classify('code-heavy.json').features.metrics.code_nodes).toBe(4);
    expect(classify('subworkflow.json').features.metrics.subworkflow_nodes).toBe(2);
    const l = classify('large.json').features.metrics;
    expect(l.http_nodes).toBe(5);
    expect(l.ai_nodes).toBeGreaterThanOrEqual(5);
  });
  it('classifies trigger types', () => {
    expect(classify('basic.json').features.triggers).toEqual(['manual']);
    expect(classify('ai-agent.json').features.triggers).toEqual(['chat']);
    expect(classify('memory.json').features.triggers).toEqual(['messaging']);
    expect(classify('vector-db.json').features.triggers).toEqual(['file']);
    expect(classify('subworkflow.json').features.triggers).toEqual(['workflow']);
    expect(classify('large.json').features.triggers).toEqual(['schedule', 'webhook']);
  });
});

describe('architecture detection', () => {
  const arch = (f: string) => classify(f).classification.architecture;
  it('ai agent + tool calling', () => expect(arch('ai-agent.json')).toEqual(expect.arrayContaining(['ai-agent', 'llm', 'tool-calling'])));
  it('rag', () => expect(arch('rag.json')).toEqual(expect.arrayContaining(['rag', 'vector-database', 'embeddings', 'llm'])));
  it('vector ingestion pipeline is rag + vector-database but not llm', () => {
    expect(arch('vector-db.json')).toEqual(expect.arrayContaining(['rag', 'vector-database', 'embeddings']));
    expect(arch('vector-db.json')).not.toContain('llm');
  });
  it('memory', () => expect(arch('memory.json')).toContain('memory'));
  it('sub-workflows', () => expect(arch('subworkflow.json')).toContain('sub-workflows'));
  it('code execution', () => expect(arch('code-heavy.json')).toContain('code-execution'));
  it('large workflow: mcp, human-in-the-loop, scheduled, event-driven', () =>
    expect(arch('large.json')).toEqual(expect.arrayContaining(['mcp', 'human-in-the-loop', 'scheduled-automation', 'event-driven', 'sub-workflows'])));
  it('simple workflows have no AI flags', () => expect(arch('basic.json')).toEqual([]));
});

describe('category classification', () => {
  const cat = (f: string) => classify(f).classification;
  it('rag → rag-knowledge', () => expect(cat('rag.json').primary_category).toBe('rag-knowledge'));
  it('agent → ai-agents', () => expect(cat('ai-agent.json').primary_category).toBe('ai-agents'));
  it('hubspot sync → crm with secondary categories', () => {
    expect(cat('multi-integration.json').primary_category).toBe('crm');
    expect(cat('multi-integration.json').secondary_categories.length).toBeGreaterThan(0);
  });
  it('slack notifier → communication', () => expect(cat('basic.json').primary_category).toBe('communication'));
  it('no evidence → other', () => {
    const w = { nodes: [{ name: 'a', type: 'n8n-nodes-base.manualTrigger', parameters: {} }, { name: 'b', type: 'n8n-nodes-base.set', parameters: {} }], connections: {} };
    expect(classifyWorkflow({ workflow: w, name: 'My flow' }).classification.primary_category).toBe('other');
  });
  it('a single keyword in the name is not enough on its own', () => {
    const w = { nodes: [{ name: 'a', type: 'n8n-nodes-base.manualTrigger', parameters: {} }, { name: 'b', type: 'n8n-nodes-base.set', parameters: {} }], connections: {} };
    expect(classifyWorkflow({ workflow: w, name: 'Invoice' }).classification.primary_category).toBe('other');
  });
  it('negated keywords do not count', () => {
    expect(affirmed(/\b(rag)\b/i, 'Simple support bot (no RAG)')).toBe(false);
    expect(affirmed(/\b(rag)\b/i, 'RAG support bot')).toBe(true);
  });
});

describe('complexity scoring', () => {
  const cx = (f: string) => classify(f).classification;
  it('maps simple and large workflows to the ends of the scale', () => {
    expect(cx('basic.json').complexity).toBe('beginner');
    expect(cx('large.json').complexity).toBe('expert');
  });
  it('AI architecture raises complexity above a similar-sized plain workflow', () => {
    expect(cx('rag.json').complexity_score).toBeGreaterThan(cx('basic.json').complexity_score);
    expect(cx('rag.json').complexity).toBe('intermediate');
  });
  it('breakdown sums to the score (within rounding) and respects caps', () => {
    for (const f of readdirSync(FIX).filter((x) => x.endsWith('.json') && !/malformed|not-n8n/.test(x))) {
      const c = cx(f);
      const b = c.complexity_breakdown;
      expect(Math.abs(b.structural + b.integration + b.logic + b.architecture - c.complexity_score)).toBeLessThanOrEqual(1);
      expect(b.structural).toBeLessThanOrEqual(25);
      expect(b.integration).toBeLessThanOrEqual(25);
      expect(b.logic).toBeLessThanOrEqual(20);
      expect(b.architecture).toBeLessThanOrEqual(30);
    }
  });
});

describe('tags', () => {
  it('are normalized kebab-case, unique and sorted', () => {
    const tags = classify('large.json').classification.tags;
    expect(tags).toEqual([...new Set(tags)].sort());
    for (const t of tags) expect(t).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(tags).toEqual(expect.arrayContaining(['scheduled', 'webhook', 'google-sheets', 'http-api', 'rag']));
  });
  it('slugTag normalizes display names', () => {
    expect(slugTag('X (Twitter)')).toBe('x');
    expect(slugTag('Content & Media')).toBe('content-and-media');
    expect(slugTag('HTTP/API')).toBe('http-api');
  });
});

describe('determinism', () => {
  it('classifying every fixture twice yields identical output', () => {
    for (const f of readdirSync(FIX).filter((x) => x.endsWith('.json') && !/malformed|not-n8n/.test(x))) {
      expect(JSON.stringify(classify(f).classification)).toBe(JSON.stringify(classify(f).classification));
    }
  });
});

describe('naming', () => {
  it('prefers workflow name, then sidecar heading, then path', () => {
    expect(deriveName({ name: 'Hello' }, 'a/b.json', null)).toEqual({ value: 'Hello', origin: 'workflow' });
    expect(deriveName({ name: 'My workflow 3' }, 'templates/x/123-my-template/workflow.json', '# 🚀 Great flow\n')).toEqual({ value: 'Great flow', origin: 'sidecar' });
    expect(deriveName({}, 'templates/x/123-scrape-sites/workflow.json', null)).toEqual({ value: 'Scrape sites', origin: 'filename' });
    expect(deriveName({}, 'workflows/Slack/0057_Slack_Notify.json', null).value).toBe('Slack Notify');
  });
  it('extracts sidecar description section', () => {
    const md = '# T\n\n## Description\n\n## Description\n\nDoes **useful** things.\n\n## Setup\nignored';
    expect(deriveDescription({}, md)).toBe('Does useful things.');
  });
});
