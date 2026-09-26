import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv';
import { ROOT } from './registry.js';
import { contentHash, workflowId } from './hash.js';

export function loadCatalog(path = join(ROOT, 'catalog/workflows.json')) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

let compiled: ReturnType<Ajv['compile']> | null = null;
export function entryValidator() {
  if (!compiled) {
    const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });
    compiled = ajv.compile(JSON.parse(readFileSync(join(ROOT, 'schemas/workflow-metadata.schema.json'), 'utf8')));
  }
  return compiled;
}

/** Schema + invariant checks. Returns a list of human-readable problems (empty = valid). */
export function validateCatalog(catalog: { workflows: any[] }, opts: { checkLibraryFiles?: boolean } = {}): string[] {
  const validate = entryValidator();
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const w of catalog.workflows) {
    if (!validate(w)) errors.push(`${w.id}: ${validate.errors!.map((e) => `${e.instancePath} ${e.message}`).join('; ')}`);
    if (ids.has(w.id)) errors.push(`duplicate id ${w.id}`);
    ids.add(w.id);
    if (w.id !== workflowId(w.provenance?.content_hash ?? '')) errors.push(`${w.id}: id does not derive from content_hash`);
    if (w.provenance?.duplicate_count !== w.provenance?.duplicate_sources?.length) errors.push(`${w.id}: duplicate_count mismatch`);
    if (w.source?.redistributable !== (w.library_path !== null)) errors.push(`${w.id}: redistributable ↔ library_path mismatch`);
    if (opts.checkLibraryFiles && w.library_path) {
      try {
        const text = readFileSync(join(ROOT, w.library_path), 'utf8').replace(/^﻿/, '');
        if (contentHash(JSON.parse(text)) !== w.provenance.content_hash) errors.push(`${w.id}: library file hash mismatch`);
      } catch (e) {
        errors.push(`${w.id}: library file unreadable (${(e as Error).message})`);
      }
    }
  }
  return errors;
}
