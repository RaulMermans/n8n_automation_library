/**
 * Structural fingerprint: finds copies that `logic_hash` misses because an upstream collection renamed nodes, rewrote
 * connections, bumped node versions or injected error-handler nodes. Names, wiring, positions and credentials are ignored;
 * what counts is WHICH nodes are used and HOW they are configured.
 */
export interface Fingerprint {
  /** sorted short node types: the blocking key, two workflows are only compared when it is identical */
  types: string;
  /** distinct `<node type>:<word>` tokens taken from node parameters */
  tokens: Set<string>;
}

/** Below this many tokens there is not enough configuration to tell a copy from a coincidence. */
export const MIN_TOKENS = 8;
/** Minimum Jaccard similarity of the parameter tokens. */
export const MIN_SIMILARITY = 0.9;

export function fingerprint(workflow: { nodes?: unknown }): Fingerprint {
  const nodes = (Array.isArray(workflow.nodes) ? workflow.nodes : []).filter((n): n is Record<string, any> =>
    !!n && typeof n === 'object' && !String(n.type).endsWith('.stickyNote') && !String(n.id ?? '').startsWith('error-handler-'));
  const types: string[] = [];
  const tokens = new Set<string>();
  for (const n of nodes) {
    const type = String(n.type).split('.').pop()!;
    types.push(type);
    for (const w of JSON.stringify(n.parameters ?? {}).match(/[\p{L}\p{N}_]{3,}/gu) ?? []) tokens.add(`${type}:${w.toLowerCase()}`);
  }
  return { types: types.sort().join('|'), tokens };
}

export function isStructuralCopy(a: Fingerprint, b: Fingerprint): boolean {
  if (a.types !== b.types || !a.types.includes('|')) return false;
  const [small, large] = a.tokens.size <= b.tokens.size ? [a.tokens, b.tokens] : [b.tokens, a.tokens];
  if (small.size < MIN_TOKENS || small.size / large.size < MIN_SIMILARITY) return false;
  let shared = 0;
  for (const t of small) if (large.has(t)) shared++;
  return shared / (small.size + large.size - shared) >= MIN_SIMILARITY;
}
