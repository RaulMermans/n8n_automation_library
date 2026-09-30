/**
 * Workflow JSON → read-only graph model. Purely structural: nothing is executed or evaluated; expressions stay text.
 * Shared by the static site, the curation CLI and the build (no Node or DOM dependencies).
 */
import { analyzeNodeType, displayNameFromBase, groupsOf, DISPLAY, type NodeTypeInfo } from '../classifier/vocabulary';
import { triggerType } from '../classifier/features';
import { resolveConnections, connectivityMetrics, type UnresolvedCause, type UnresolvedConnection } from './connectivity';

export const GRAPH_VERSION = '2.0.0';

/** Small semantic node taxonomy (visual classes). */
export type NodeClass = 'trigger' | 'ai' | 'data' | 'communication' | 'content' | 'logic' | 'transform' | 'code' | 'api' | 'subworkflow' | 'output';

export const CLASS_LABEL: Record<NodeClass, string> = {
  trigger: 'Trigger', ai: 'AI', data: 'Data', communication: 'Communication', content: 'Content', logic: 'Logic',
  transform: 'Transform', code: 'Code', api: 'API / service', subworkflow: 'Sub-workflow', output: 'Output',
};

export type AiRole = 'agent' | 'model' | 'embeddings' | 'memory' | 'vector store' | 'tool' | 'output parser' | 'document loader' | 'chain' | 'analysis' | 'MCP' | 'AI';

export interface GraphNode {
  id: string; // n0, n1, … in JSON order (stable)
  name: string;
  type: string;
  cls: NodeClass;
  role: string; // short human label: "Schedule trigger", "Google Sheets", "AI Agent", "If"
  aiRole: AiRole | null;
  integration: string | null;
  trigger: string | null; // trigger class (features.triggerType)
  disabled: boolean;
  subNode: boolean; // AI supply node (model/memory/tool/…) that only feeds another node
  duplicateName: boolean; // its name is shared with another node (connections to that name are ambiguous)
  x: number;
  y: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: 'main' | 'ai';
  connectionType: string; // main, ai_languageModel, ai_tool, …
  sourceOutput: number;
}

/** Connection entries that do not resolve are never drawn; they are reported here (see ./connectivity.ts). */
export interface GraphIssues {
  raw: number;
  unresolved: number;
  byCause: Partial<Record<UnresolvedCause, number>>;
  duplicateNames: string[];
  ambiguous: number;
  malformed: number;
  unresolvedList: UnresolvedConnection[];
}

export interface WorkflowGraph {
  version: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  stickyNotes: number;
  layout: 'original' | 'computed';
  issues: GraphIssues;
  width: number;
  height: number;
}

export const NODE_W = 184;
export const NODE_H = 56;
/** Above this, the interactive canvas is not drawn by default (structure list + stats still shown). */
export const MAX_INTERACTIVE_NODES = 250;

const CODE = new Set(['code', 'function', 'functionItem', 'toolCode', 'executeCommand']);
const API = new Set(['httpRequest', 'httpRequestTool', 'toolHttpRequest', 'graphql']);
const SUBWF = new Set(['executeWorkflow', 'toolWorkflow', 'retrieverWorkflow']);
const LOGIC = new Set(['if', 'switch', 'merge', 'filter', 'splitInBatches', 'splitInBatchesV3', 'wait', 'noOp', 'stopAndError', 'limit', 'removeDuplicates', 'sort', 'compareDatasets']);
const OUTPUT = new Set(['respondToWebhook', 'form']);

export function aiRoleOf(info: NodeTypeInfo): AiRole | null {
  const b = info.base;
  if (/mcp/i.test(info.type)) return 'MCP';
  if (!info.isLangchain && !groupsOf(info.integration ?? '').includes('llm') && b !== 'aiTransform') return null;
  if (b === 'agent' || b === 'agentTool' || b === 'openAiAssistant') return 'agent';
  if (/^(lmChat|lm[A-Z])/.test(b) || /^(openAi|googleGemini|anthropic|ollama|mistralAi|groq)$/.test(b)) return 'model';
  if (b.startsWith('embeddings')) return 'embeddings';
  if (b.startsWith('memory')) return 'memory';
  if (b.startsWith('vectorStore') || b.startsWith('retriever')) return 'vector store';
  if (b.startsWith('outputParser')) return 'output parser';
  if (b.startsWith('textSplitter') || b.startsWith('document')) return 'document loader';
  if (b.startsWith('chain')) return 'chain';
  if (/^(informationExtractor|textClassifier|sentimentAnalysis)$/.test(b)) return 'analysis';
  if (info.isTool || b.startsWith('tool')) return 'tool';
  return 'AI';
}

export function classifyNode(info: NodeTypeInfo): NodeClass {
  const g = info.integration ? groupsOf(info.integration) : [];
  if (info.isTrigger) return 'trigger';
  if (SUBWF.has(info.base)) return 'subworkflow';
  if (CODE.has(info.base) || (info.isLangchain && info.base === 'code')) return 'code';
  if (info.isLangchain || g.includes('llm') || g.includes('media_ai') || info.base === 'aiTransform' || /mcp/i.test(info.type)) return 'ai';
  if (API.has(info.base)) return 'api';
  if (OUTPUT.has(info.base)) return 'output';
  if (LOGIC.has(info.base)) return 'logic';
  if (g.some((x) => ['database', 'spreadsheet', 'vector_db', 'files', 'documents'].includes(x))) return 'data';
  if (g.some((x) => ['messaging', 'email', 'email_marketing'].includes(x))) return 'communication';
  if (g.some((x) => ['social', 'cms'].includes(x))) return 'content';
  if (info.integration) return 'api';
  return 'transform';
}

const TRIGGER_WORD: Record<string, string> = {
  manual: 'Manual trigger', webhook: 'Webhook', schedule: 'Schedule', email: 'Email trigger', form: 'Form trigger', chat: 'Chat trigger',
  messaging: 'Message trigger', database: 'Data trigger', file: 'File trigger', 'app-event': 'App trigger', workflow: 'Called by workflow',
  mcp: 'MCP server trigger', other: 'Trigger',
};
const humanize = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

export function roleLabel(info: NodeTypeInfo, cls: NodeClass, ai: AiRole | null): string {
  const integ = info.integration ? (DISPLAY[info.integration] ?? displayNameFromBase(info.integration, info.displayBase)) : null;
  if (cls === 'trigger') {
    const t = triggerType(info);
    return integ && !['httprequest'].includes(info.integration!) && t !== 'schedule' && t !== 'manual' && t !== 'webhook' ? `${integ} trigger` : TRIGGER_WORD[t];
  }
  if (ai === 'agent') return 'AI Agent';
  if (ai === 'model') return integ ? `${integ} model` : 'Language model';
  if (ai && ai !== 'AI' && ai !== 'tool' && integ) return `${integ} ${ai}`;
  if (ai === 'tool') return integ ? `${integ} tool` : humanize(info.base.replace(/^tool/, '') || 'Tool') + ' tool';
  if (ai) return humanize(info.base);
  if (cls === 'api' && API.has(info.base)) return info.base === 'graphql' ? 'GraphQL' : 'HTTP request';
  if (cls === 'subworkflow') return 'Sub-workflow';
  if (integ && info.integration !== 'httprequest') return integ;
  return humanize(info.displayBase || info.base);
}

type RawNode = { name?: unknown; type?: unknown; id?: unknown; position?: unknown; disabled?: unknown; parameters?: unknown };

/** Parses untrusted workflow JSON into nodes and RESOLVED edges only (no layout). Resolution: ./connectivity.ts. */
export function parseGraph(wf: unknown): Omit<WorkflowGraph, 'layout' | 'width' | 'height'> & { positions: ([number, number] | null)[] } {
  const c = resolveConnections(wf);
  const raw = functionalRawNodes(wf) as RawNode[];
  const positions: ([number, number] | null)[] = [];
  const dup = new Set(c.duplicateNames);
  const nodes: GraphNode[] = c.nodes.map((f) => {
    const info = analyzeNodeType(f.type);
    const cls = classifyNode(info);
    const ai = cls === 'ai' || cls === 'code' ? aiRoleOf(info) : null;
    const p = raw[f.index]?.position;
    positions.push(Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [Number(p[0]), Number(p[1])] : null);
    return {
      id: `n${f.index}`, name: f.name, type: f.type, cls, role: roleLabel(info, cls, ai), aiRole: ai,
      integration: info.integration ? (DISPLAY[info.integration] ?? displayNameFromBase(info.integration, info.displayBase)) : null,
      trigger: info.isTrigger ? triggerType(info) : null, disabled: f.disabled, subNode: false, duplicateName: dup.has(f.name), x: 0, y: 0,
    };
  });
  const edges: GraphEdge[] = c.resolved.map((e, i) => ({
    id: `e${i}`, source: `n${e.source}`, target: `n${e.target}`, kind: e.type === 'main' ? 'main' : 'ai', connectionType: e.type, sourceOutput: e.output,
  }));
  // AI supply nodes: only feed others via ai_* connections, never take part in the main flow
  const mainTouched = new Set(edges.filter((e) => e.kind === 'main').flatMap((e) => [e.source, e.target]));
  const aiSources = new Set(edges.filter((e) => e.kind === 'ai').map((e) => e.source));
  for (const n of nodes) n.subNode = aiSources.has(n.id) && !mainTouched.has(n.id);
  const m = connectivityMetrics(c);
  const issues: GraphIssues = {
    raw: c.raw, unresolved: c.unresolved.length, byCause: m.unresolved_by_cause, duplicateNames: c.duplicateNames,
    ambiguous: m.ambiguous_connections, malformed: m.malformed, unresolvedList: c.unresolved,
  };
  return { version: GRAPH_VERSION, nodes, edges, stickyNotes: c.stickyNotes, issues, positions };
}

/** Raw node objects aligned with graph node ids (n0, n1, …) — for sanitised inspection only. */
export function functionalRawNodes(wf: unknown): Record<string, unknown>[] {
  const w = (wf && typeof wf === 'object' ? wf : {}) as { nodes?: unknown };
  const raw = Array.isArray(w.nodes) ? (w.nodes as RawNode[]) : [];
  return raw.filter((n) => n && typeof n === 'object' && typeof n.type === 'string' && !analyzeNodeType(n.type as string).isSticky) as Record<string, unknown>[];
}
