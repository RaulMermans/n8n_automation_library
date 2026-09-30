/**
 * DISCOVERY SCORE — "how promising is this workflow for human inspection?"
 *
 * Deterministic, machine-generated, and deliberately NOT a quality judgement:
 *   classification   → what is this workflow?
 *   complexity_score → how technically complex is it?
 *   discovery score  → how interesting might it be to inspect?   (this file)
 *   curation         → is it actually worth recommending?          (humans only)
 *
 * score = clamp(0, 100, min(Σ SIGNAL_WEIGHTS[signal] + COMPLEXITY_BAND[complexity] − Σ CAUTION_PENALTIES[caution], structural cap))
 * Every point is explained by a controlled label; see docs/DISCOVERY.md.
 */
import type { Features } from '../classifier/features.js';
import type { Classification } from '../classifier/index.js';
import type { Importability } from '../graph/health';

export const DISCOVERY_VERSION = '1.3.0';

export const SIGNAL_WEIGHTS = {
  agentic: 10,
  'rag-system': 10,
  'mcp-enabled': 8,
  'human-in-the-loop': 7,
  'tool-rich': 6,
  'tool-calling': 3,
  'memory-enabled': 5,
  'reusable-pattern': 5,
  'multi-stage': 5,
  'integration-rich': 6,
  'multi-integration': 3,
  'database-backed': 3,
  'advanced-api-orchestration': 4,
  'error-handling': 4,
  'content-pipeline': 4,
  'sales-pipeline': 4,
  'research-pipeline': 4,
  'monitoring-system': 4,
  'multi-channel': 3,
  multimodal: 3,
  documented: 5,
  described: 3,
} as const;
export type Signal = keyof typeof SIGNAL_WEIGHTS;

export const CAUTION_PENALTIES = {
  synthetic: 25,
  // 1.3.0: structural cautions come from workflow health / importability (docs/WORKFLOW_HEALTH.md) and replace
  // 'mostly-unconnected' and 'broken-connections'. At most one of the first three applies.
  'structurally-broken': 35,
  disconnected: 30,
  'structurally-degraded': 8,
  'ambiguous-node-names': 4,
  'very-small': 20,
  'near-duplicate': 10,
  'generic-name': 8,
  'unusually-large': 8,
  'sparse-metadata': 5,
  'catalog-only': 3,
} as const;
export type Caution = keyof typeof CAUTION_PENALTIES;

/** Moderate/high complexity is a positive signal; beyond "advanced" it is not rewarded further. */
export const COMPLEXITY_BAND = { beginner: 0, intermediate: 6, advanced: 12, expert: 10 } as const;

export const SIGNAL_ORDER = Object.keys(SIGNAL_WEIGHTS) as Signal[];
export const CAUTION_ORDER = Object.keys(CAUTION_PENALTIES) as Caution[];

export interface Discovery {
  score: number;
  signals: Signal[];
  cautions: Caution[];
  version: string;
}

export interface DiscoveryContext {
  name: string;
  nameOrigin: 'workflow' | 'sidecar' | 'filename';
  hasDescription: boolean;
  synthetic: boolean;
  redistributable: boolean;
  /** static structural importability (1.3.0) */
  importability?: Importability;
  /** connections left unresolved because a node name is shared by several nodes (1.3.0) */
  ambiguousConnections?: boolean;
  /** true when the workflow is in a near-duplicate group but is not its representative */
  nearDuplicateVariant?: boolean;
}

const GENERIC_NAME = [
  /^(my )?(workflow|template|automation|untitled( workflow)?|test|new workflow)( \d+)?$/i,
  /^[a-z0-9]+ (workflow|automation|automate|automation workflow)$/i, // "Set Workflow", "Httprequest Workflow"
  /^(copy of|test|untitled)\b/i,
  /^a workflow with the .+ node$/i, // node demo stubs
];

export function isGenericName(name: string, origin: DiscoveryContext['nameOrigin']): boolean {
  const n = name.trim();
  if (GENERIC_NAME.some((r) => r.test(n))) return true;
  return origin === 'filename' && / \d+$/.test(n); // "Form data to google sheets 3" — numbered export copies
}

const AGENTIC_FLAGS = ['ai-agent', 'rag', 'mcp', 'memory', 'tool-calling', 'human-in-the-loop', 'sub-workflows'];

export function discoverySignals(f: Features, c: Classification, ctx: DiscoveryContext): { signals: Signal[]; cautions: Caution[] } {
  const m = f.metrics;
  const arch = new Set(c.architecture);
  const cats = new Set([c.primary_category, ...c.secondary_categories]);
  const trig = new Set(f.triggers);
  const g = (k: string) => f.groupCounts[k] ?? 0;
  const nonHttp = f.integrations.filter((i) => i.key !== 'httprequest').length;
  const s = new Set<Signal>();

  if (arch.has('ai-agent')) s.add('agentic');
  if (arch.has('rag')) s.add('rag-system');
  if (arch.has('mcp')) s.add('mcp-enabled');
  if (arch.has('human-in-the-loop')) s.add('human-in-the-loop');
  if (m.tool_nodes >= 3) s.add('tool-rich');
  else if (arch.has('tool-calling')) s.add('tool-calling');
  if (arch.has('memory')) s.add('memory-enabled');
  if (f.bases.has('executeWorkflowTrigger') || f.bases.has('mcpTrigger') || f.bases.has('toolWorkflow') || (f.bases.has('webhook') && f.bases.has('respondToWebhook'))) s.add('reusable-pattern');
  if (m.nodes >= 10 && (m.branches >= 2 || m.subworkflow_nodes > 0 || m.loop_nodes > 0)) s.add('multi-stage');
  if (nonHttp >= 4) s.add('integration-rich');
  else if (nonHttp >= 2) s.add('multi-integration');
  if (arch.has('database')) s.add('database-backed');
  if (m.http_nodes >= 3) s.add('advanced-api-orchestration');
  if (f.errorHandling) s.add('error-handling');
  if (arch.has('content-generation') && (cats.has('content-media') || cats.has('social-media') || cats.has('marketing'))) s.add('content-pipeline');
  if ((cats.has('sales-lead-generation') || cats.has('crm')) && nonHttp >= 2) s.add('sales-pipeline');
  if ((cats.has('research') || cats.has('rag-knowledge')) && arch.has('llm') && (g('search') > 0 || arch.has('scraping') || arch.has('rag'))) s.add('research-pipeline');
  if (cats.has('monitoring-alerts') && (trig.has('schedule') || arch.has('event-driven')) && g('messaging') + g('email') > 0) s.add('monitoring-system');
  if (g('messaging') + g('email') >= 2) s.add('multi-channel');
  if (arch.has('multimodal')) s.add('multimodal');
  if (m.sticky_notes > 0) s.add('documented');
  if (ctx.hasDescription) s.add('described');

  const k = new Set<Caution>();
  if (ctx.synthetic) k.add('synthetic');
  // structure (1.3.0): broken files and unwired node sheets stay searchable but are not ranked as if they worked
  if (ctx.importability === 'structurally-broken') k.add('structurally-broken');
  else if (ctx.importability === 'reference-showcase') k.add('disconnected');
  else if (ctx.importability === 'structurally-degraded') k.add('structurally-degraded');
  if (ctx.ambiguousConnections) k.add('ambiguous-node-names');
  if (m.nodes <= 2) k.add('very-small');
  if (ctx.nearDuplicateVariant) k.add('near-duplicate');
  if (isGenericName(ctx.name, ctx.nameOrigin)) k.add('generic-name');
  if (m.nodes >= 60 && !AGENTIC_FLAGS.some((a) => arch.has(a))) k.add('unusually-large');
  if (!ctx.hasDescription && m.sticky_notes === 0 && ctx.nameOrigin === 'filename') k.add('sparse-metadata');
  if (!ctx.redistributable) k.add('catalog-only');

  return { signals: SIGNAL_ORDER.filter((x) => s.has(x)), cautions: CAUTION_ORDER.filter((x) => k.has(x)) };
}

/**
 * 1.3.0: ceilings for structurally unusable workflows. Their architecture signals describe nodes that are not wired
 * (or whose connections do not resolve), so a large signal sum must not lift them into the top of the ranking.
 * They stay searchable; they just never outrank structurally sound workflows on the strength of unwired nodes.
 */
export const STRUCTURAL_SCORE_CAP: Partial<Record<Caution, number>> = { 'structurally-broken': 15, disconnected: 25 };

export function discoveryScore(signals: readonly Signal[], cautions: readonly Caution[], complexity: Classification['complexity']): number {
  let score: number = COMPLEXITY_BAND[complexity];
  for (const x of signals) score += SIGNAL_WEIGHTS[x];
  for (const x of cautions) score -= CAUTION_PENALTIES[x];
  for (const x of cautions) { const cap = STRUCTURAL_SCORE_CAP[x]; if (cap !== undefined) score = Math.min(score, cap); }
  return Math.max(0, Math.min(100, score));
}

export function computeDiscovery(f: Features, c: Classification, ctx: DiscoveryContext): Discovery {
  const { signals, cautions } = discoverySignals(f, c, ctx);
  return { score: discoveryScore(signals, cautions, c.complexity), signals, cautions, version: DISCOVERY_VERSION };
}

/** Re-derive the score after a caution is added/removed (used once near-duplicate groups are known). */
export function withCaution(d: Discovery, caution: Caution, complexity: Classification['complexity']): Discovery {
  const cautions = CAUTION_ORDER.filter((x) => x === caution || d.cautions.includes(x));
  return { ...d, cautions, score: discoveryScore(d.signals, cautions, complexity) };
}
