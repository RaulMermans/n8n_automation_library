import type { Features } from './features.js';

/* ============================== CATEGORIES ============================== */

export const CATEGORIES = [
  { id: 'ai-agents', label: 'AI Agents' },
  { id: 'rag-knowledge', label: 'RAG & Knowledge' },
  { id: 'content-media', label: 'Content & Media' },
  { id: 'social-media', label: 'Social Media' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'sales-lead-generation', label: 'Sales & Lead Generation' },
  { id: 'crm', label: 'CRM' },
  { id: 'customer-support', label: 'Customer Support' },
  { id: 'ecommerce', label: 'Ecommerce' },
  { id: 'finance', label: 'Finance' },
  { id: 'research', label: 'Research' },
  { id: 'scraping-extraction', label: 'Scraping & Extraction' },
  { id: 'data-analytics', label: 'Data & Analytics' },
  { id: 'engineering', label: 'Engineering' },
  { id: 'devops', label: 'DevOps' },
  { id: 'monitoring-alerts', label: 'Monitoring & Alerts' },
  { id: 'documents-files', label: 'Documents & Files' },
  { id: 'productivity', label: 'Productivity' },
  { id: 'operations', label: 'Operations' },
  { id: 'communication', label: 'Communication' },
  { id: 'other', label: 'Other' },
] as const;
export type CategoryId = (typeof CATEGORIES)[number]['id'];

/**
 * Each category is scored from independent evidence:
 *   groups   — service groups of the workflow's integrations (weight per group, counted once)
 *   arch     — architecture characteristics
 *   bases    — specific node types
 *   triggers — trigger classes
 *   text     — keyword patterns, matched in name (×2), description (×1.5) and sticky notes (×0.5);
 *              total text contribution capped at TEXT_CAP so words alone never outweigh structure.
 * A category qualifies with score ≥ MIN_SCORE (2.5). A single name keyword (2 points) therefore
 * cannot classify a workflow on its own — it needs corroboration.
 * `primaryWeight` (<1) discounts categories that usually describe HOW a workflow is built or WHERE it
 * delivers (agents, messaging, files, spreadsheets) rather than WHAT it is for. It applies only to the
 * choice of primary category; such categories still appear as secondary.
 */
interface CategoryRule {
  groups?: Record<string, number>;
  arch?: Record<string, number>;
  bases?: Record<string, number>;
  triggers?: Record<string, number>;
  text?: RegExp[];
  /** bonus when the only services used are databases/spreadsheets and there are no HTTP calls (pure data movement), v1.1.0 */
  dataStoreOnly?: number;
  /** multiplier applied only when choosing the PRIMARY category (default 1) */
  primaryWeight?: number;
}

export const MIN_SCORE = 2.5;
export const TEXT_CAP = 4;
const W = { name: 2, description: 1.5, notes: 0.5 };

const rx = (...words: string[]) => words.map((w) => new RegExp(`\\b(${w})\\b`, 'i'));

export const CATEGORY_RULES: Record<Exclude<CategoryId, 'other'>, CategoryRule> = {
  'ai-agents': {
    arch: { 'ai-agent': 4, 'tool-calling': 1.5, mcp: 1.5, memory: 1 },
    primaryWeight: 0.8,
    text: rx('agents?', 'ai assistant', 'assistant', 'copilot', 'autonomous', 'multi-agent', 'chatbot'),
  },
  'rag-knowledge': {
    arch: { rag: 5, 'vector-database': 1, embeddings: 1 },
    text: rx('rag', 'knowledge ?base', 'retrieval', 'vector', 'embeddings?', 'semantic search', 'chat with (your |the )?(docs|documents|pdfs?|data|files)', 'q&a', 'faq'),
  },
  'content-media': {
    arch: { 'content-generation': 3, multimodal: 1.5 },
    groups: { cms: 3, media_ai: 2.5 },
    text: rx('content', 'blog', 'articles?', 'videos?', 'podcasts?', 'images?', 'scripts?', 'copywriting', 'thumbnails?', 'captions?', 'voice ?over', 'text[- ]to[- ]speech', 'transcri(be|ption|pt)', 'youtube', 'story', 'stories'),
  },
  'social-media': {
    groups: { social: 3.5 },
    text: rx('social media', 'social', 'tweets?', 'instagram', 'linkedin posts?', 'tiktok', 'facebook', 'reddit', 'threads', 'hashtags?', 'influencers?', 'x \\(twitter\\)', 'twitter'),
  },
  marketing: {
    groups: { email_marketing: 3, marketing: 3 },
    text: rx('marketing', 'campaigns?', 'win-?back', 'promotions?', 'retention', 'discount codes?', 'seo', 'newsletters?', 'ads', 'advertis\\w*', 'brand\\w*', 'audience', 'landing pages?', 'keywords?', 'backlinks?', 'utm', 'conversion'),
  },
  'sales-lead-generation': {
    groups: { sales_enrichment: 3.5, crm: 1 },
    text: rx('leads?', 'lead gen\\w*', 'prospect\\w*', 'outreach', 'cold (email|outreach)', 'sales', 'enrich\\w*', 'b2b', 'qualif\\w*', 'icp', 'deals?'),
  },
  crm: {
    groups: { crm: 3.5 },
    text: rx('crm', 'contacts?', 'deals?', 'pipeline stages?', 'accounts?', 'customer records?', 'opportunit(y|ies)'),
  },
  'customer-support': {
    groups: { support: 3.5 },
    text: rx('support', 'tickets?', 'help ?desk', 'customer[- ]service', 'customer[- ]support', 'complaints?', 'inquir(y|ies)', 'faq', 'escalat\\w*', 'refunds?'),
  },
  ecommerce: {
    groups: { ecommerce: 3.5 },
    text: rx('e-?commerce', 'shop', 'store', 'orders?', 'products?', 'cart', 'inventory', 'sku', 'checkout', 'shopify', 'woocommerce', 'fulfil+ment'),
  },
  finance: {
    groups: { finance: 3.5 },
    text: rx('invoices?', 'payments?', 'expenses?', 'accounting', 'finance', 'financial', 'budget', 'crypto\\w*', 'stocks?', 'trading', 'receipts?', 'billing', 'tax(es)?', 'bank\\w*', 'transactions?', 'bitcoin', 'revenue'),
  },
  research: {
    groups: { search: 3 },
    text: rx('research', 'competitors?', 'competitive', 'market research', 'news', 'trends?', 'papers?', 'arxiv', 'insights?', 'investigat\\w*', 'deep research', 'fact[- ]check\\w*', 'web search'),
  },
  'scraping-extraction': {
    arch: { scraping: 4 },
    bases: { informationExtractor: 1.5 },
    text: rx('scrap(e|er|es|ing)', 'crawl\\w*', 'extract\\w*', 'parse|parsing', 'harvest\\w*', 'web data'),
  },
  'data-analytics': {
    groups: { analytics: 3, database: 2, spreadsheet: 1.5 },
    dataStoreOnly: 1.5,
    primaryWeight: 0.85,
    text: rx('analytics', 'reports?', 'reporting', 'dashboards?', 'kpis?', 'metrics', 'sql', 'etl', 'data pipeline', 'data sync', 'sync', 'aggregat\\w*', 'statistics', 'charts?', 'analy[sz](e|is|ing)', 'insights?'),
  },
  engineering: {
    groups: { code_hosting: 3, infra_messaging: 3 },
    arch: { 'code-execution': 0.5 },
    bases: { n8n: 1.5 },
    text: rx('code', 'developers?', 'pull requests?', 'prs?', 'commits?', 'bugs?', 'github issues?', 'repositor(y|ies)', 'jwt', 'testing', 'n8n workflows?', 'documentation', 'github', 'code review', 'release notes'),
  },
  devops: {
    groups: { devops: 2.5 },
    bases: { executeCommand: 2, ssh: 2 },
    text: rx('deploy\\w*', 'servers?', 'infrastructure', 'backups?', 'ci/cd', 'docker', 'kubernetes', 'ssl', 'dns', 'devops', 'logs?', 'security', 'vulnerabilit(y|ies)', 'self-hosted'),
  },
  'monitoring-alerts': {
    groups: { monitoring: 3.5 },
    bases: { errorTrigger: 3.5 },
    text: rx('monitor\\w*', 'alerts?', 'alerting', 'notif(y|ies|ication)s?', 'uptime', 'downtime', 'status', 'watch\\w*', 'track (changes|prices)', 'errors?', 'incidents?', 'thresholds?', 'price drops?'),
  },
  'documents-files': {
    groups: { documents: 3, files: 2 },
    bases: { extractFromFile: 2, readPDF: 2, convertToFile: 1, spreadsheetFile: 1, compression: 1, readWriteFile: 1 },
    text: rx('pdfs?', 'documents?', 'files?', 'docx', 'ocr', 'uploads?', 'attachments?', 'convert\\w*', 'contracts?', 'resumes?', 'cvs?'),
    primaryWeight: 0.6,
  },
  productivity: {
    groups: { productivity: 3, scheduling: 2 },
    text: rx('tasks?', 'to-?dos?', 'reminders?', 'calendar', 'meetings?', 'notes', 'personal', 'daily (digest|summary|briefing)', 'organi[sz]e\\w*', 'inbox', 'email triage', 'productivity', 'schedul\\w*'),
    primaryWeight: 0.7,
  },
  operations: {
    groups: { hr: 3.5, forms: 1.5 },
    triggers: { form: 1 },
    text: rx('hr', 'recruit\\w*', 'onboard\\w*', 'employees?', 'candidates?', 'hiring', 'approvals?', 'shipments?', 'logistics', 'compliance', 'operations', 'procurement', 'tenders?', 'vendors?', 'job applications?', 'leave requests?', 'attendance', 'registrations?', 'bookings?'),
  },
  communication: {
    groups: { messaging: 2.5, email: 2.5 },
    triggers: { messaging: 1.5, email: 1.5 },
    text: rx('emails?', 'messages?', 'sms', 'auto[- ]?repl(y|ies)', 'repl(y|ies)', 'inbox', 'broadcast', 'bot'),
    primaryWeight: 0.5,
  },
};

/** True when the workflow makes no HTTP calls and every external service it uses is a database/spreadsheet. */
export function isDataStoreOnly(f: Features): boolean {
  return f.metrics.http_nodes === 0 && f.integrations.length > 0 && f.integrations.every((i) => i.groups.includes('database') || i.groups.includes('spreadsheet'));
}

export interface CategoryResult {
  primary: CategoryId;
  secondary: CategoryId[];
  scores: Partial<Record<CategoryId, number>>;
}

/** True when the pattern matches at least once without a negation right before it ("no RAG", "without code"). */
export function affirmed(p: RegExp, text: string): boolean {
  const g = new RegExp(p.source, p.flags.includes('g') ? p.flags : p.flags + 'g');
  for (const m of text.matchAll(g)) {
    const before = text.slice(Math.max(0, m.index! - 12), m.index);
    if (!/\b(no|not|without|non)[\s-]+$/i.test(before)) return true;
  }
  return false;
}

function textScore(patterns: RegExp[] | undefined, t: Features['text']): number {
  if (!patterns) return 0;
  let s = 0;
  for (const p of patterns) {
    if (affirmed(p, t.name)) s += W.name;
    else if (affirmed(p, t.description)) s += W.description;
    else if (affirmed(p, t.notes)) s += W.notes;
  }
  return Math.min(TEXT_CAP, s);
}

export function scoreCategories(f: Features): CategoryResult {
  const scores: Partial<Record<CategoryId, number>> = {};
  const arch = new Set(f.architecture);
  const trig = new Set(f.triggers);
  for (const [id, r] of Object.entries(CATEGORY_RULES) as [Exclude<CategoryId, 'other'>, CategoryRule][]) {
    let s = 0;
    for (const [g, w] of Object.entries(r.groups ?? {})) if ((f.groupCounts[g] ?? 0) > 0) s += w;
    for (const [a, w] of Object.entries(r.arch ?? {})) if (arch.has(a)) s += w;
    for (const [b, w] of Object.entries(r.bases ?? {})) if (f.bases.has(b)) s += w;
    for (const [t, w] of Object.entries(r.triggers ?? {})) if (trig.has(t as any)) s += w;
    if (r.dataStoreOnly && isDataStoreOnly(f)) s += r.dataStoreOnly;
    s += textScore(r.text, f.text);
    if (s > 0) scores[id] = Math.round(s * 100) / 100;
  }
  const order = CATEGORIES.map((c) => c.id as CategoryId);
  const qualified = (Object.entries(scores) as [CategoryId, number][])
    .filter(([, s]) => s >= MIN_SCORE)
    .sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]));
  if (!qualified.length) return { primary: 'other', secondary: [], scores };

  const primaryScore = (id: CategoryId, s: number) => s * (CATEGORY_RULES[id as Exclude<CategoryId, 'other'>].primaryWeight ?? 1);
  const ranked = [...qualified].sort((a, b) => primaryScore(b[0], b[1]) - primaryScore(a[0], a[1]) || order.indexOf(a[0]) - order.indexOf(b[0]));
  const primary = ranked[0][0];
  const top = ranked[0][1];
  const secondary = qualified
    .filter(([id, s]) => id !== primary && s >= Math.max(MIN_SCORE, top * 0.5))
    .slice(0, 3)
    .map(([id]) => id);
  return { primary, secondary, scores };
}

/* ============================== COMPLEXITY ============================== */

export const COMPLEXITY_THRESHOLDS = { intermediate: 20, advanced: 40, expert: 60 } as const;
export type Complexity = 'beginner' | 'intermediate' | 'advanced' | 'expert';

export const ARCH_POINTS: Record<string, number> = {
  'ai-agent': 6, llm: 3, rag: 6, 'vector-database': 2, memory: 3, 'tool-calling': 4, mcp: 5,
  'human-in-the-loop': 3, multimodal: 3, database: 2, 'sub-workflows': 2,
};

export interface ComplexityResult {
  score: number;
  level: Complexity;
  breakdown: { structural: number; integration: number; logic: number; architecture: number };
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function scoreComplexity(f: Features): ComplexityResult {
  const m = f.metrics;
  const structural = Math.min(15, m.nodes * 0.5) + Math.min(6, m.branches * 1.5) + Math.min(4, Math.max(0, m.triggers - 1) * 2);
  const nonHttpIntegrations = f.integrations.filter((i) => i.key !== 'httprequest').length;
  const integration = Math.min(18, nonHttpIntegrations * 3) + Math.min(7, m.http_nodes * 1.5);
  const logic = Math.min(9, m.code_nodes * 3) + Math.min(6, m.subworkflow_nodes * 2) + Math.min(3, m.loop_nodes * 1.5)
    + (f.bases.has('stopAndError') || f.bases.has('errorTrigger') ? 2 : 0);
  let architecture = 0;
  for (const a of f.architecture) architecture += ARCH_POINTS[a] ?? 0;
  architecture = Math.min(30, architecture);
  const score = Math.min(100, Math.round(structural + integration + logic + architecture));
  const level: Complexity = score >= COMPLEXITY_THRESHOLDS.expert ? 'expert'
    : score >= COMPLEXITY_THRESHOLDS.advanced ? 'advanced'
    : score >= COMPLEXITY_THRESHOLDS.intermediate ? 'intermediate' : 'beginner';
  return { score, level, breakdown: { structural: r1(structural), integration: r1(integration), logic: r1(logic), architecture: r1(architecture) } };
}

/* ================================ TAGS ================================== */

export const TRIGGER_TAGS: Record<string, string> = {
  manual: 'manual-trigger', webhook: 'webhook', schedule: 'scheduled', email: 'email-trigger', form: 'form',
  chat: 'chat-interface', messaging: 'messaging-trigger', database: 'database-trigger', file: 'file-trigger',
  'app-event': 'app-event', workflow: 'sub-workflow-entry', mcp: 'mcp-server', other: 'other-trigger',
};

/** Controlled topic tags. Each needs ≥2 distinct pattern hits across name+description, or 1 hit in the name. */
export const TOPIC_TAGS: Record<string, RegExp[]> = {
  'lead-generation': rx('leads?', 'lead gen\\w*', 'prospect\\w*'),
  'competitor-research': rx('competitors?', 'competitive (analysis|intelligence)'),
  seo: rx('seo', 'keywords?', 'backlinks?', 'serp'),
  newsletter: rx('newsletters?'),
  summarization: rx('summar(y|ies|ize|ise|izes|izing|ization)'),
  translation: rx('translat\\w*'),
  transcription: rx('transcri(be|bes|ption|pt|pts)'),
  'sentiment-analysis': rx('sentiment'),
  chatbot: rx('chat ?bots?', 'conversational'),
  'invoice-processing': rx('invoices?'),
  'resume-screening': rx('resumes?', 'cvs?', 'candidates?'),
  'image-generation': rx('image generat\\w*', 'generat\\w* images?', 'dall-?e', 'stable diffusion', 'midjourney', 'flux'),
  'video-generation': rx('video generat\\w*', 'generat\\w* videos?', 'text[- ]to[- ]video', 'faceless'),
  'text-to-speech': rx('text[- ]to[- ]speech', 'tts', 'voice ?over', 'elevenlabs'),
  'web-search': rx('web search', 'search the web', 'google search', 'serp'),
  reporting: rx('reports?', 'reporting'),
  'data-sync': rx('sync\\w*', 'synchroni[sz]\\w*'),
  backup: rx('backups?'),
  'email-triage': rx('email triage', 'categori[sz]e emails?', 'label emails?', 'inbox (zero|management)'),
  'meeting-notes': rx('meeting (notes|minutes|summar\\w*)', 'transcripts? of meetings?'),
  'customer-feedback': rx('feedback', 'reviews?', 'nps', 'surveys?'),
  'knowledge-base': rx('knowledge ?base'),
  onboarding: rx('onboard\\w*'),
  'price-tracking': rx('price (tracking|monitor\\w*|drops?|alerts?)'),
  'social-posting': rx('(post|publish)\\w* (to|on) (linkedin|instagram|x|twitter|facebook|tiktok|social)'),
  'appointment-booking': rx('appointments?', 'booking', 'book (a )?(meeting|call)'),
};

export function slugTag(s: string): string {
  return s.toLowerCase().replace(/&/g, ' and ').replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export function buildTags(f: Features, extra: { synthetic?: boolean } = {}): string[] {
  const tags = new Set<string>();
  for (const i of f.integrations) tags.add(i.key === 'httprequest' ? 'http-api' : slugTag(i.name));
  for (const a of f.architecture) tags.add(a);
  for (const t of f.triggers) tags.add(TRIGGER_TAGS[t]);
  const nd = `${f.text.name}\n${f.text.description}`;
  for (const [tag, pats] of Object.entries(TOPIC_TAGS)) {
    const inName = pats.some((p) => affirmed(p, f.text.name));
    const hits = pats.filter((p) => affirmed(p, nd)).length;
    if (inName || hits >= 2) tags.add(tag);
  }
  if (f.metrics.community_nodes > 0) tags.add('community-nodes');
  if (extra.synthetic) tags.add('synthetic');
  tags.delete('');
  return [...tags].sort();
}
