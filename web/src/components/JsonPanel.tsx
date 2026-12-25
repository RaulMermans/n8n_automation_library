'use client';
import { useState } from 'react';
import { loadWorkflowJson } from '@/lib/data';
import { copyText, downloadFilename, downloadText, jsonAvailability } from '@/lib/json-actions';
import type { CatalogEntry } from '@/lib/types';
import { downloadWarning, STATIC_DISCLAIMER } from './StructureHealth';

/** View / Copy / Download for redistributable workflows; an intentional upstream link otherwise. */
export function JsonPanel({ entry, sourceLabel }: { entry: CatalogEntry; sourceLabel: string }) {
  const avail = jsonAvailability(entry);
  const [text, setText] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ msg: string; error?: boolean } | null>(null);

  if (avail.kind === 'upstream') {
    return (
      <section className="panel upstream" aria-labelledby="json-heading">
        <h2 id="json-heading">Workflow JSON</h2>
        <h3>Workflow available from original source</h3>
        <p>
          This library catalogs and classifies this workflow, but does not redistribute its JSON: the licence of
          {' '}<strong>{sourceLabel}</strong> does not clearly cover the workflow files (status: {avail.licenseStatus}).
          Get it directly from its original publisher.
        </p>
        <div className="json-actions">
          {avail.sourceUrl && <a className="btn btn--primary" href={avail.sourceUrl} target="_blank" rel="noopener noreferrer">View original<span className="visually-hidden"> (opens in a new tab)</span> ↗</a>}
          {avail.templateUrl && <a className="btn" href={avail.templateUrl} target="_blank" rel="noopener noreferrer">n8n.io template<span className="visually-hidden"> (opens in a new tab)</span> ↗</a>}
          {!avail.sourceUrl && !avail.templateUrl && <p className="caption">No upstream link is recorded for this source.</p>}
        </div>
      </section>
    );
  }

  const ensure = async () => {
    if (text !== null) return text;
    setBusy(true);
    try {
      const t = await loadWorkflowJson(entry);
      setText(t);
      return t;
    } finally {
      setBusy(false);
    }
  };
  const run = async (action: 'view' | 'copy' | 'download') => {
    setStatus(null);
    try {
      const t = await ensure();
      if (action === 'view') setOpen((o) => !o);
      if (action === 'copy') { await copyText(t); setStatus({ msg: 'Workflow JSON copied to the clipboard. Paste it into the n8n editor to import.' }); }
      if (action === 'download') { const name = downloadFilename(entry.name, entry.id); downloadText(t, name); setStatus({ msg: `Downloaded ${name}` }); }
    } catch (e) {
      setStatus({ msg: (e as Error).message || 'The workflow JSON could not be loaded.', error: true });
    }
  };

  const lines = text ? text.split('\n').length : null;
  // structural problems never block access: the file stays available, with the truth next to the button
  const warning = downloadWarning(entry);
  const broken = entry.importability_status === 'structurally-broken';
  return (
    <section className="panel" aria-labelledby="json-heading">
      <h2 id="json-heading">Workflow JSON</h2>
      {warning && (
        <div className={`notice notice--${warning.level}`} role="note" id="json-structure-warning">
          <span><strong>{warning.level === 'reference' ? 'Reference workflow.' : warning.level === 'minor' ? 'Minor structural issues.' : 'Structural issues.'}</strong> {warning.text} <span className="caption">{STATIC_DISCLAIMER}</span></span>
        </div>
      )}
      <div className="json-actions">
        <button type="button" className="btn" aria-expanded={open} aria-controls="json-view" onClick={() => run('view')} disabled={busy}>{open ? 'Hide JSON' : 'View JSON'}</button>
        <button type="button" className="btn" onClick={() => run('copy')} disabled={busy}>Copy JSON</button>
        <button type="button" className={`btn${broken ? '' : ' btn--primary'}`} onClick={() => run('download')} disabled={busy}
          aria-describedby={warning ? 'json-structure-warning' : undefined}>{broken ? 'Download anyway' : 'Download JSON'}</button>
      </div>
      <p className={`status-msg${status?.error ? ' status-msg--error' : ''}`} role="status" aria-live="polite">{busy ? 'Loading…' : status?.msg ?? ''}</p>
      {open && text !== null && (
        <>
          <p className="caption">{text.includes('REDACTED_CREDENTIAL') ? 'Upstream file, credentials redacted' : 'Unmodified upstream file'} · {lines?.toLocaleString('en')} lines · {(text.length / 1024).toFixed(1)} KB</p>
          <pre id="json-view" className="json-view" tabIndex={0} aria-label="Workflow JSON">{text}</pre>
        </>
      )}
    </section>
  );
}
