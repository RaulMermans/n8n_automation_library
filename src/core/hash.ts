import { createHash } from 'node:crypto';

/**
 * Canonical JSON: recursively sorted object keys, no insignificant whitespace.
 * Array order is preserved (it can be meaningful), so only formatting and key order
 * are ignored — exactly the differences that never change a workflow's behaviour.
 */
export function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']';
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalize(obj[k])).join(',') + '}';
}

export function sha256(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Exact-duplicate key: hash of the full canonicalized workflow. */
export function contentHash(workflow: unknown): string {
  return sha256(canonicalize(workflow));
}

const VOLATILE_TOP = new Set(['id', 'versionId', 'meta', 'pinData', 'active', 'tags', 'createdAt', 'updatedAt', 'name', 'shared', 'isArchived', 'staticData', 'triggerCount', 'settings', 'description', 'notes']);
const VOLATILE_NODE = new Set(['id', 'position', 'webhookId', 'credentials', 'notesInFlow', 'notes']);

/**
 * Near-duplicate signal (NOT used for consolidation): hash of the executable logic only —
 * functional nodes (sticky notes removed) sorted by name, without ids/positions/credentials,
 * plus connections. Two workflows sharing it differ only in cosmetics or export metadata.
 * Extension point for future similarity work; see docs/ARCHITECTURE.md.
 */
export function logicHash(workflow: { nodes?: unknown; connections?: unknown }): string {
  const nodes = Array.isArray(workflow.nodes) ? workflow.nodes : [];
  const kept = nodes
    .filter((n): n is Record<string, unknown> => !!n && typeof n === 'object' && (n as any).type !== 'n8n-nodes-base.stickyNote')
    .map((n) => Object.fromEntries(Object.entries(n).filter(([k]) => !VOLATILE_NODE.has(k))))
    .sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? '')) || canonicalize(a).localeCompare(canonicalize(b)));
  const rest = Object.fromEntries(Object.entries(workflow).filter(([k]) => !VOLATILE_TOP.has(k) && k !== 'nodes'));
  return sha256(canonicalize({ ...rest, nodes: kept }));
}

/** Stable, deterministic workflow id derived from the exact-duplicate key. */
export function workflowId(hash: string): string {
  return 'wf_' + hash.slice(0, 16);
}
