import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './registry.js';

/**
 * Library files whose hard-coded third-party credentials were replaced with a placeholder.
 * Maps workflow id → content hash of the redacted file. `provenance.content_hash` (and the id) still describe the upstream file.
 */
export function loadRedactions(): Record<string, string> {
  const path = join(ROOT, 'sources/redactions.json');
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).workflows : {};
}
