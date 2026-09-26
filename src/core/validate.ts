export type ValidationStatus = 'valid' | 'invalid_json' | 'not_n8n_workflow' | 'empty_workflow';

export interface ValidationResult {
  status: ValidationStatus;
  reason?: string;
  workflow?: Record<string, any>;
}

/**
 * A file is accepted as an n8n workflow when it parses as a JSON object with
 * a `nodes` array whose entries carry a string `type`, and a `connections` object.
 * The parsed value is returned untouched — validation never mutates source JSON.
 */
export function validateWorkflowText(text: string): ValidationResult {
  let data: unknown;
  try {
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch (e) {
    return { status: 'invalid_json', reason: (e as Error).message.slice(0, 200) };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { status: 'not_n8n_workflow', reason: `top-level ${Array.isArray(data) ? 'array' : typeof data}` };
  }
  const wf = data as Record<string, any>;
  if (!Array.isArray(wf.nodes)) return { status: 'not_n8n_workflow', reason: 'missing nodes array' };
  if (!wf.connections || typeof wf.connections !== 'object' || Array.isArray(wf.connections)) {
    return { status: 'not_n8n_workflow', reason: 'missing connections object' };
  }
  const bad = wf.nodes.findIndex((n: any) => !n || typeof n !== 'object' || typeof n.type !== 'string');
  if (bad !== -1) return { status: 'not_n8n_workflow', reason: `node ${bad} has no string type` };
  const functional = wf.nodes.filter((n: any) => n.type !== 'n8n-nodes-base.stickyNote');
  if (functional.length === 0) return { status: 'empty_workflow', reason: 'no functional nodes' };
  return { status: 'valid', workflow: wf };
}
