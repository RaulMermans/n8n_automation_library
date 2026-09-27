/**
 * Parameter sanitisation for read-only node inspection. Imported workflow JSON is untrusted:
 * credentials are never shown (only their type keys), secret-like keys/values are redacted, code is summarised,
 * URLs lose credentials and query strings, strings are truncated. Output is plain text for escaped rendering.
 */

export interface SafeParam { key: string; value: string }
export interface SafeNodeDetails {
  params: SafeParam[];
  redacted: number;
  omitted: number;
  credentialTypes: string[];
  notes: string | null;
}

export const REDACTED = '[redacted]';
const MAX_ENTRIES = 24;
const MAX_STR = 140;

const SECRET_KEY = /(pass(word|wd|phrase)?|secret|token|api[-_ ]?key|apikey|access[-_ ]?key|auth(orization)?|bearer|cookie|session|signature|private[-_ ]?key|client[-_ ]?secret|credential|jwt|otp|pin$|x-api)/i;
const MODE_KEY = /^(authentication|genericAuthType|nodeCredentialType|authType)$/;
const CODE_KEY = /^(jsCode|pythonCode|functionCode|code|query|sqlQuery|script|command|html|css)$/i;
const SECRET_VALUE = [
  /\b(sk|pk|rk)[-_](live|test|proj|ant)?[-_]?[A-Za-z0-9]{12,}/,
  /\b(xox[abpors]|ghp|gho|ghu|ghs|github_pat|glpat|hf|AKIA|AIza|ya29)[-_A-Za-z0-9.]{8,}/,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/i,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/, // JWT
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

/** Long unbroken token of mixed letters+digits (≥ 32 chars) — likely a key; UUID-shaped ids are allowed. */
function highEntropy(s: string): boolean {
  for (const t of s.split(/[\s"',;:()[\]{}<>]+/)) {
    if (t.length < 32 || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t) || /^https?:/i.test(t)) continue;
    if (/^[A-Za-z0-9+/=_-]+$/.test(t) && /[A-Za-z]/.test(t) && /\d/.test(t)) return true;
  }
  return false;
}

export function looksSecret(s: string): boolean {
  return SECRET_VALUE.some((r) => r.test(s)) || highEntropy(s);
}

/** Strip userinfo and query/fragment from every URL inside a string. */
export function scrubUrls(s: string): string {
  return s.replace(/\b(https?|wss?|ftp):\/\/[^\s"'<>`]+/gi, (u) => {
    const m = /^([a-z]+:\/\/)(?:[^@/\s]*@)?([^/?#\s]*)([^?#\s]*)([?#].*)?$/i.exec(u);
    return m ? `${m[1]}${m[2]}${m[3]}${m[4] ? '?…' : ''}` : u;
  });
}

function text(v: string): string {
  const s = scrubUrls(v.replace(/\s+/g, ' ').trim());
  return s.length > MAX_STR ? s.slice(0, MAX_STR - 1) + '…' : s;
}

function scalar(key: string, v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'boolean' || typeof v === 'number') return String(v);
  if (typeof v !== 'string') return null;
  // mode selectors such as authentication: "predefinedCredentialType" are labels, not secrets
  if (MODE_KEY.test(key) && /^[A-Za-z]{1,40}$/.test(v)) return v;
  if (SECRET_KEY.test(key) || looksSecret(v)) return REDACTED;
  const expr = v.startsWith('=');
  return (expr ? 'expression: ' : '') + text(expr ? v.slice(1) : v);
}

export function sanitizeNode(node: { parameters?: unknown; credentials?: unknown; notes?: unknown }): SafeNodeDetails {
  const params: SafeParam[] = [];
  let redacted = 0;
  let omitted = 0;
  const push = (key: string, value: string) => {
    if (value === REDACTED) redacted++;
    if (params.length < MAX_ENTRIES) params.push({ key, value });
    else omitted++;
  };

  const walk = (key: string, v: unknown, depth: number) => {
    const leaf = key.split('.').pop()!;
    if (v && typeof v === 'object' && !Array.isArray(v) && (v as Record<string, unknown>).__rl) {
      const rl = v as { value?: unknown; cachedResultName?: unknown };
      const shown = typeof rl.cachedResultName === 'string' && rl.cachedResultName ? rl.cachedResultName : rl.value;
      const s = scalar(leaf, shown);
      if (s !== null) push(key, s);
      return;
    }
    if (typeof v === 'string' && CODE_KEY.test(leaf) && v.trim()) {
      push(key, `${v.split('\n').length} line${v.includes('\n') ? 's' : ''} of ${/sql|query/i.test(leaf) ? 'query' : 'code'} (not shown; see JSON)`);
      return;
    }
    if (SECRET_KEY.test(leaf) && !(MODE_KEY.test(leaf) && typeof v === 'string' && /^[A-Za-z]{1,40}$/.test(v)) && v !== null && v !== undefined && v !== '' && typeof v !== 'boolean') { push(key, REDACTED); return; }
    if (Array.isArray(v)) {
      // name/value pair lists (headers, query params, Set assignments): judge secrecy by the pair's name
      if (v.length && v.every((x) => x && typeof x === 'object' && 'name' in x)) {
        for (const pair of v.slice(0, 12)) {
          const name = String((pair as { name: unknown }).name ?? '').slice(0, 60) || '(unnamed)';
          const val = (pair as { value?: unknown }).value;
          const s = SECRET_KEY.test(name) ? REDACTED : scalar(name, val);
          push(`${key}.${name}`, s ?? '—');
        }
        if (v.length > 12) omitted += v.length - 12;
        return;
      }
      if (depth >= 2) { push(key, `[${v.length} item${v.length === 1 ? '' : 's'}]`); return; }
      v.slice(0, 5).forEach((x, i) => walk(`${key}[${i}]`, x, depth + 1));
      if (v.length > 5) omitted += v.length - 5;
      return;
    }
    if (v && typeof v === 'object') {
      if (depth >= 2) { push(key, '{…}'); return; }
      for (const k of Object.keys(v as object).sort()) walk(key ? `${key}.${k}` : k, (v as Record<string, unknown>)[k], depth + 1);
      return;
    }
    const s = scalar(leaf, v);
    if (s !== null) push(key, s);
  };

  const p = node.parameters;
  if (p && typeof p === 'object' && !Array.isArray(p)) {
    for (const k of Object.keys(p as object).sort()) walk(k, (p as Record<string, unknown>)[k], 0);
  }
  const creds = node.credentials && typeof node.credentials === 'object' ? Object.keys(node.credentials as object).sort() : [];
  const notes = typeof node.notes === 'string' && node.notes.trim() ? (looksSecret(node.notes) ? REDACTED : text(node.notes)) : null;
  return { params, redacted, omitted, credentialTypes: creds, notes };
}
