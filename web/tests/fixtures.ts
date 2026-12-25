import type { CatalogEntry, SearchRecord } from '@/lib/types';

/** Minimal, valid-shaped records for UI tests (not a data source for the app). */
export function rec(p: Partial<SearchRecord> & { id: string; name: string }): SearchRecord {
  return {
    description: null, primary_category: 'other', secondary_categories: [], complexity: 'beginner', complexity_score: 10,
    discovery_score: 10, integrations: [], architecture: [], triggers: ['manual'], tags: [], discovery_signals: [], discovery_cautions: [],
    source_id: 'zie619', license_status: 'declared', synthetic: false, redistributable: true, near_duplicate_group_id: null,
    near_duplicate_count: 0, near_duplicate_representative: true, curation_status: null, featured: false, search_text: '',
    health: 'healthy', importability: 'likely-importable',
    ...p,
  };
}

export const RECORDS: SearchRecord[] = [
  rec({ id: 'wf_0000000000000001', name: 'Slack AI agent for support', description: 'Answers questions in Slack using OpenAI.', primary_category: 'ai-agents', complexity: 'advanced', complexity_score: 55, discovery_score: 70, integrations: ['OpenAI', 'Slack'], architecture: ['ai-agent', 'llm', 'memory'], discovery_signals: ['agentic'], search_text: 'slack ai agent support ai agents' }),
  rec({ id: 'wf_0000000000000002', name: 'YouTube competitor research', description: 'Tracks competitor channels.', primary_category: 'research', complexity: 'intermediate', complexity_score: 30, discovery_score: 40, integrations: ['YouTube', 'Google Sheets'], architecture: ['scheduled-automation'], search_text: 'youtube competitor research research' }),
  rec({ id: 'wf_0000000000000003', name: 'Docs RAG chatbot', primary_category: 'rag-knowledge', complexity: 'expert', complexity_score: 80, discovery_score: 84, integrations: ['OpenAI', 'Qdrant'], architecture: ['ai-agent', 'rag'], redistributable: false, license_status: 'unclear', source_id: 'scrapernode', near_duplicate_group_id: 'nd_aaaaaaaaaaaa', near_duplicate_count: 2, search_text: 'docs rag chatbot rag knowledge' }),
  rec({ id: 'wf_0000000000000004', name: 'Synthetic Slack agent', primary_category: 'ai-agents', complexity: 'advanced', complexity_score: 50, discovery_score: 0, integrations: ['Slack'], architecture: ['ai-agent'], synthetic: true, source_id: 'ker102', search_text: 'synthetic slack agent ai agents' }),
  rec({ id: 'wf_0000000000000005', name: 'Docs RAG chatbot (copy)', primary_category: 'rag-knowledge', complexity: 'expert', complexity_score: 80, discovery_score: 74, integrations: ['OpenAI', 'Qdrant'], architecture: ['ai-agent', 'rag'], near_duplicate_group_id: 'nd_aaaaaaaaaaaa', near_duplicate_count: 2, near_duplicate_representative: false, search_text: 'docs rag chatbot copy rag knowledge' }),
  rec({ id: 'wf_0000000000000006', name: 'Café invoice parser', primary_category: 'finance', complexity: 'beginner', complexity_score: 12, discovery_score: 20, integrations: ['Gmail'], curation_status: 'recommended', featured: true, search_text: 'cafe invoice parser finance' }),
];

export function entry(p: Partial<CatalogEntry> & { id: string; name: string; redistributable?: boolean }): CatalogEntry {
  const redistributable = p.redistributable ?? true;
  return {
    name_origin: 'workflow', description: 'A workflow.', library_path: redistributable ? `workflows/library/${p.id.slice(3, 5)}/${p.id}.json` : null,
    source: {
      source_id: redistributable ? 'zie619' : 'scrapernode', repository: redistributable ? 'Zie619/n8n-workflows' : 'ScraperNode/awesome-n8n-templates',
      path: 'workflows/x.json', filename: 'x.json', url: 'https://github.com/example/repo/blob/abc/workflows/x.json',
      n8n_template_url: redistributable ? null : 'https://n8n.io/workflows/6542', commit: 'a'.repeat(40), license: 'MIT',
      license_status: redistributable ? 'declared' : 'unclear', upstream_license: null, redistributable, synthetic: false, subset: null,
      upstream_category: null, ingested_at: '2026-01-01T00:00:00.000Z',
    },
    classification: {
      primary_category: 'ai-agents', secondary_categories: [], category_scores: {}, complexity: 'advanced', complexity_score: 50,
      complexity_breakdown: { structural: 10, integration: 10, logic: 10, architecture: 20 }, tags: [], architecture: ['ai-agent'], classifier_version: '1.1.0',
    },
    discovery: { score: 60, signals: ['agentic'], cautions: redistributable ? [] : ['catalog-only'], version: '1.1.0' },
    integrations: ['Slack'], triggers: ['chat'],
    metrics: { nodes: 5, sticky_notes: 0, connections: 4, raw_connections: 4, unresolved_connections: 0, triggers: 1, branches: 0, integrations: 1, ai_nodes: 2, code_nodes: 0, http_nodes: 0, database_nodes: 0, vector_store_nodes: 0, subworkflow_nodes: 0, tool_nodes: 1, community_nodes: 0, loop_nodes: 0, distinct_node_types: 5 },
    provenance: { content_hash: 'b'.repeat(64), logic_hash: 'c'.repeat(64), duplicate_count: 0, duplicate_sources: [] },
    near_duplicate: null,
    curation: { status: null, quality_score: null, featured: false, why_saved: null, notes: null },
    workflow_health: health(redistributable ? 'library-file' : 'upstream-snapshot'),
    importability_status: 'likely-importable',
    ...p,
  } as CatalogEntry;
}

/** Structural health for UI tests (shape of catalog entries' workflow_health). */
export function health(basis: 'library-file' | 'upstream-snapshot', o: Partial<CatalogEntry['workflow_health']['metrics']> & { status?: CatalogEntry['workflow_health']['status']; issues?: CatalogEntry['workflow_health']['issues'] } = {}): CatalogEntry['workflow_health'] {
  const { status = 'healthy', issues = [], ...m } = o;
  return {
    status, score: status === 'healthy' ? 100 : 40, basis, issues, version: '1.0.0',
    metrics: {
      nodes: 5, raw_connections: 4, resolved_connections: 4, unresolved_connections: 0, repeated_connections: 0, unresolved_by_cause: {}, branches: 0,
      connected_nodes: 5, disconnected_nodes: 0, connected_components: 1, largest_component: 5, trigger_connected_nodes: 5, triggers: 1,
      duplicate_node_names: 0, ambiguous_connections: 0, malformed: 0, node_type_mismatches: 0, ...m,
    },
  };
}

/** fetch() stand-in serving a map of url → body (string or object); 404 otherwise. */
export function fakeFetch(files: Record<string, unknown>, calls: string[] = []) {
  return async (url: string) => {
    calls.push(url);
    if (!(url in files)) return new Response('not found', { status: 404 });
    const body = files[url];
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200 });
  };
}
