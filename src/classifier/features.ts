import { analyzeNodeType, displayNameFromBase, groupsOf, DISPLAY, type NodeTypeInfo } from './vocabulary';
import { resolveConnections, connectivityMetrics, type Connectivity } from '../graph/connectivity';

export type TriggerType =
  | 'manual' | 'webhook' | 'schedule' | 'email' | 'form' | 'chat' | 'messaging' | 'database' | 'file'
  | 'app-event' | 'workflow' | 'mcp' | 'other';

export interface Metrics {
  nodes: number; // functional nodes (sticky notes excluded)
  sticky_notes: number;
  /** 2.0.0: RESOLVED connections (distinct, all types; both ends resolve by node name — see src/graph/connectivity.ts) */
  connections: number;
  /** every entry declared in the JSON `connections` object (the pre-2.0.0 meaning of `connections`) */
  raw_connections: number;
  /** declared entries that do not resolve to a unique node name */
  unresolved_connections: number;
  triggers: number;
  /** 2.0.0: from resolved `main` connections only: Σ (distinct targets − 1) over nodes feeding > 1 node */
  branches: number;
  integrations: number;
  ai_nodes: number;
  code_nodes: number;
  http_nodes: number;
  database_nodes: number;
  vector_store_nodes: number;
  subworkflow_nodes: number;
  tool_nodes: number;
  community_nodes: number;
  loop_nodes: number;
  distinct_node_types: number;
}

export interface Features {
  metrics: Metrics;
  triggers: TriggerType[];
  integrations: { key: string; name: string; groups: string[] }[];
  groupCounts: Record<string, number>; // how many distinct integrations fall in each group
  bases: Set<string>; // node base names (e.g. "agent", "httpRequest") for rule checks
  architecture: string[];
  /** explicit error handling: stopAndError / errorTrigger nodes or a node with an error output branch */
  errorHandling: boolean;
  text: { name: string; description: string; notes: string };
}

const FORM_TRIGGER = /form|survey|typeform|jotform|tally|wufoo/i;
const MESSAGING_TRIGGER = /telegram|slack|discord|whatsapp|twilio|mattermost|teams|line|wati|signal|matrix|rocketchat|zulip|webex/i;
const EMAIL_TRIGGER = /gmail|outlook|imap|email|mail/i;
const FILE_TRIGGER = /drive|dropbox|box|onedrive|localFile|ftp|s3|nextcloud/i;

export function triggerType(info: NodeTypeInfo): TriggerType {
  const b = info.base;
  if (b === 'manualTrigger' || b === 'start') return 'manual';
  if (b === 'webhook') return 'webhook';
  if (b === 'scheduleTrigger' || b === 'cron' || b === 'interval') return 'schedule';
  if (b === 'chatTrigger' || b === 'manualChatTrigger') return 'chat';
  if (b === 'mcpTrigger') return 'mcp';
  if (b === 'executeWorkflowTrigger' || b === 'errorTrigger' || b === 'n8nTrigger' || b === 'workflowTrigger') return 'workflow';
  if (b === 'formTrigger' || FORM_TRIGGER.test(b)) return 'form';
  if (b === 'emailReadImap' || EMAIL_TRIGGER.test(b)) return 'email';
  if (MESSAGING_TRIGGER.test(b)) return 'messaging';
  const g = info.integration ? groupsOf(info.integration) : [];
  if (g.includes('database') || g.includes('spreadsheet')) return 'database';
  if (FILE_TRIGGER.test(b)) return 'file';
  if (b === 'rssFeedReadTrigger') return 'app-event';
  if (info.integration && !/^(mqtt|amqp|kafka|rabbitmq)$/.test(info.integration)) return 'app-event';
  return 'other';
}

const CODE_BASES = new Set(['code', 'function', 'functionItem', 'toolCode', 'executeCommand']);
const HTTP_BASES = new Set(['httpRequest', 'httpRequestTool', 'toolHttpRequest', 'graphql']);
const SUBWF_BASES = new Set(['executeWorkflow', 'executeWorkflowTrigger', 'toolWorkflow', 'retrieverWorkflow']);
const LOOP_BASES = new Set(['splitInBatches', 'splitInBatchesV3']);
const LLM_LC = /^(lmChat|lm[A-Z]|chainLlm|chainSummarization|chainRetrievalQa|informationExtractor|textClassifier|sentimentAnalysis|openAi|openAiAssistant|googleGemini|anthropic|ollama|agent)/;
const TRIGGER_TYPES_EVENT = new Set<TriggerType>(['webhook', 'email', 'form', 'chat', 'messaging', 'database', 'file', 'app-event', 'mcp']);

const CONTENT_TEXT = /\b(generat\w*|writ(e|es|ing)|creat(e|es|ing)|draft\w*|compos\w*|repurpos\w*)\b[^.\n]{0,60}\b(posts?|articles?|blogs?|content|scripts?|captions?|newsletters?|copy|stor(y|ies)|videos?|images?|thumbnails?|tweets?|podcasts?|reels?|shorts)\b/i;
const SCRAPE_TEXT = /\b(scrap(e|er|es|ing)|crawl(er|s|ing)?)\b/i;

export interface ClassifyInput {
  workflow: { nodes: any[]; connections: Record<string, any> };
  name: string;
  description?: string | null;
  /** pre-computed resolution (the build passes it so it is computed once per workflow) */
  connectivity?: Connectivity;
}

export function extractFeatures({ workflow, name, description, connectivity }: ClassifyInput): Features {
  const nodes = workflow.nodes;
  const bases = new Set<string>();
  const types = new Set<string>();
  const triggers = new Set<TriggerType>();
  const integ = new Map<string, { key: string; name: string; groups: string[] }>();
  const notes: string[] = [];
  const m: Metrics = {
    nodes: 0, sticky_notes: 0, connections: 0, raw_connections: 0, unresolved_connections: 0, triggers: 0, branches: 0, integrations: 0, ai_nodes: 0, code_nodes: 0,
    http_nodes: 0, database_nodes: 0, vector_store_nodes: 0, subworkflow_nodes: 0, tool_nodes: 0, community_nodes: 0,
    loop_nodes: 0, distinct_node_types: 0,
  };
  let hitl = false;
  let llmNode = false;
  let errorHandling = false;
  let multimodalParam = false;
  let scrapeParam = false;

  for (const n of nodes) {
    const info = analyzeNodeType(n.type);
    if (info.isSticky) {
      m.sticky_notes++;
      const c = n.parameters?.content;
      if (typeof c === 'string') notes.push(c);
      continue;
    }
    m.nodes++;
    types.add(n.type);
    bases.add(info.base);
    const p = n.parameters ?? {};
    const groups = info.integration ? groupsOf(info.integration) : [];

    if (info.base === 'stopAndError' || info.base === 'errorTrigger' || n.onError === 'continueErrorOutput') errorHandling = true;
    if (info.isTrigger) { m.triggers++; triggers.add(triggerType(info)); }
    if (info.isTool) m.tool_nodes++;
    if (info.isCommunity) m.community_nodes++;
    if (CODE_BASES.has(info.base) || (info.isLangchain && info.base === 'code')) m.code_nodes++;
    if (HTTP_BASES.has(info.base)) m.http_nodes++;
    if (SUBWF_BASES.has(info.base)) m.subworkflow_nodes++;
    if (LOOP_BASES.has(info.base)) m.loop_nodes++;
    if (info.isLangchain && info.base.startsWith('vectorStore')) m.vector_store_nodes++;
    if (groups.includes('database')) m.database_nodes++;
    const isAi = (info.isLangchain && !info.isTrigger) || groups.includes('llm') || groups.includes('media_ai') || info.base === 'aiTransform';
    if (isAi) m.ai_nodes++;
    // LLM = a node that calls a language model (embeddings/vector stores from an LLM vendor do not count)
    if ((info.isLangchain ? LLM_LC.test(info.base) : groups.includes('llm')) || info.base === 'aiTransform') llmNode = true;

    if (p.operation === 'sendAndWait' || (info.base === 'wait' && (p.resume === 'webhook' || p.resume === 'form'))
      || (info.base === 'form' && !info.isLangchain) || info.base === 'chatHitlTool' || info.integration === 'gotohuman') hitl = true;
    if (isAi && ['image', 'audio', 'video'].includes(p.resource)) multimodalParam = true;
    if (info.base === 'htmlExtract' || (info.base === 'html' && p.operation === 'extractHtmlContent')) scrapeParam = true;

    if (info.integration) {
      const prev = integ.get(info.integration);
      if (!prev) integ.set(info.integration, { key: info.integration, name: DISPLAY[info.integration] ?? titleCase(displayNameFromBase(info.integration, info.displayBase)), groups });
    }
  }
  m.distinct_node_types = types.size;

  // connections: resolved structure only (unresolved entries are counted, never treated as edges)
  const c = connectivity ?? resolveConnections(workflow);
  const cm = connectivityMetrics(c);
  m.connections = cm.resolved_connections;
  m.raw_connections = cm.raw_connections;
  m.unresolved_connections = cm.unresolved_connections;
  m.branches = cm.branches;
  const aiToolEdges = c.resolved.filter((e) => e.type === 'ai_tool').length;

  const integrations = [...integ.values()].sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
  m.integrations = integrations.length;
  const groupCounts: Record<string, number> = {};
  for (const i of integrations) for (const g of i.groups) groupCounts[g] = (groupCounts[g] ?? 0) + 1;

  const notesText = notes.join('\n').slice(0, 4000);
  const text = { name: name ?? '', description: (description ?? '').slice(0, 3000), notes: notesText };
  const allText = `${text.name}\n${text.description}\n${text.notes}`;

  // ---------------- architecture rules (documented in docs/TAXONOMY.md) ----------------
  const arch = new Set<string>();
  const has = (b: string) => bases.has(b);
  const lcBases = [...types].filter((t) => analyzeNodeType(t).isLangchain).map((t) => analyzeNodeType(t).base);
  const llm = llmNode;
  const vector = m.vector_store_nodes > 0 || (groupCounts.vector_db ?? 0) > 0 || lcBases.some((b) => b.startsWith('retriever') || b === 'toolVectorStore');
  const embeddings = lcBases.some((b) => b.startsWith('embeddings'));

  if (has('agent') || has('agentTool') || has('openAiAssistant')) arch.add('ai-agent');
  if (llm) arch.add('llm');
  if (vector && (llm || embeddings)) arch.add('rag');
  if (vector) arch.add('vector-database');
  if (embeddings) arch.add('embeddings');
  if (lcBases.some((b) => b.startsWith('memory'))) arch.add('memory');
  if (aiToolEdges > 0 || m.tool_nodes > 0) arch.add('tool-calling');
  if ([...types].some((t) => /mcp/i.test(t))) arch.add('mcp');
  if (m.subworkflow_nodes > 0) arch.add('sub-workflows');
  if (hitl) arch.add('human-in-the-loop');
  if ((groupCounts.database ?? 0) > 0) arch.add('database');
  if ((groupCounts.scraping ?? 0) > 0 || scrapeParam || (m.http_nodes > 0 && SCRAPE_TEXT.test(`${text.name}\n${text.description}`))) arch.add('scraping');
  if (m.http_nodes >= 3 || integrations.length >= 4) arch.add('api-orchestration');
  if (triggers.has('schedule')) arch.add('scheduled-automation');
  if ([...triggers].some((t) => TRIGGER_TYPES_EVENT.has(t))) arch.add('event-driven');
  if (llm && ((groupCounts.cms ?? 0) + (groupCounts.social ?? 0) + (groupCounts.media_ai ?? 0) > 0 || CONTENT_TEXT.test(allText))) arch.add('content-generation');
  if ((groupCounts.media_ai ?? 0) > 0 || multimodalParam) arch.add('multimodal');
  if (m.code_nodes > 0) arch.add('code-execution');

  return {
    metrics: m,
    triggers: [...triggers].sort(),
    integrations,
    groupCounts,
    bases,
    architecture: ARCH_ORDER.filter((a) => arch.has(a)),
    errorHandling,
    text,
  };
}

export const ARCH_ORDER = [
  'ai-agent', 'llm', 'rag', 'vector-database', 'embeddings', 'memory', 'tool-calling', 'mcp', 'sub-workflows',
  'human-in-the-loop', 'database', 'scraping', 'api-orchestration', 'scheduled-automation', 'event-driven',
  'content-generation', 'multimodal', 'code-execution',
];

function titleCase(s: string): string {
  return s.replace(/(^|\s)([a-z])/g, (_, a, b) => a + b.toUpperCase());
}
