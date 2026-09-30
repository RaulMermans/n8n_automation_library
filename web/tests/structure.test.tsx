/** Sprint 5: structural health in the UI — filters, card indicators, detail section, download warnings. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { WorkflowCard } from '@/components/WorkflowCard';
import { JsonPanel } from '@/components/JsonPanel';
import { StructureHealth, STATIC_DISCLAIMER } from '@/components/StructureHealth';
import { resetShardCache } from '@/lib/data';
import { DEFAULT_FILTERS, facetCounts, prepare, runQuery } from '@/lib/search';
import { parseFilters, serializeFilters } from '@/lib/url-state';
import { entry, health, rec } from './fixtures';

vi.mock('next/link', () => ({ default: ({ href, children, ...p }: any) => <a href={href} {...p}>{children}</a> }));

const R = [
  rec({ id: 'wf_00000000000000a1', name: 'Good', discovery_score: 50 }),
  rec({ id: 'wf_00000000000000a2', name: 'Minor', discovery_score: 40, health: 'degraded', importability: 'structurally-degraded' }),
  rec({ id: 'wf_00000000000000a3', name: 'Broken', discovery_score: 30, health: 'broken', importability: 'structurally-broken' }),
  rec({ id: 'wf_00000000000000a4', name: 'Sheet', discovery_score: 20, health: 'disconnected', importability: 'reference-showcase' }),
];
const P = prepare(R);
const VOCAB = { categories: ['other'], complexity: ['beginner'], architecture: [], integrations: [], sources: ['zie619'], structure: ['likely-importable', 'structurally-degraded', 'structurally-broken', 'reference-showcase'] };

describe('structure filters', () => {
  it('default shows every workflow (nothing is hidden by structure)', () => {
    expect(runQuery(P, DEFAULT_FILTERS).total).toBe(4);
  });
  it('filters by importability and counts each value', () => {
    expect(runQuery(P, { ...DEFAULT_FILTERS, structure: ['structurally-broken', 'reference-showcase'] }).results.map((r) => r.name)).toEqual(['Broken', 'Sheet']);
    const c = facetCounts(P, { ...DEFAULT_FILTERS, structure: ['likely-importable'] }).structure;
    expect(Object.fromEntries(c)).toEqual({ 'likely-importable': 1, 'structurally-degraded': 1, 'structurally-broken': 1, 'reference-showcase': 1 });
  });
  it('"hide workflows with structural issues" keeps only likely-importable ones', () => {
    expect(runQuery(P, { ...DEFAULT_FILTERS, hideIssues: true }).results.map((r) => r.name)).toEqual(['Good']);
  });
  it('round-trips through the URL and rejects unknown values', () => {
    const { filters, invalid } = parseFilters(new URLSearchParams('structure=structurally-broken,bogus&hide_issues=1'), VOCAB);
    expect(filters).toMatchObject({ structure: ['structurally-broken'], hideIssues: true });
    expect(invalid).toEqual(['structure=bogus']);
    expect(serializeFilters(filters)).toBe('structure=structurally-broken&hide_issues=1');
  });
});

describe('card indicators', () => {
  it('healthy cards stay uncluttered; problems get a small indicator', () => {
    const { rerender } = render(<WorkflowCard r={R[0]} />);
    expect(screen.getByRole('article').textContent).not.toMatch(/issue|Reference/i);
    rerender(<WorkflowCard r={R[1]} />);
    expect(screen.getByRole('article')).toHaveTextContent('Minor issues');
    rerender(<WorkflowCard r={R[2]} />);
    expect(screen.getByRole('article')).toHaveTextContent('Structural issues');
    rerender(<WorkflowCard r={R[3]} />);
    expect(screen.getByRole('article')).toHaveTextContent('Reference');
  });
});

describe('Workflow structure section', () => {
  it('likely importable, with the static-analysis disclaimer', () => {
    render(<StructureHealth entry={entry({ id: 'wf_00000000000000b1', name: 'Ok' })} />);
    const s = screen.getByRole('region', { name: 'Workflow structure' });
    expect(s).toHaveTextContent('Likely importable');
    expect(s).toHaveTextContent('Resolved connections4');
    expect(s).toHaveTextContent(STATIC_DISCLAIMER);
    expect(s).toHaveTextContent('Analysed from the JSON file stored in this library.');
    expect(s.textContent).not.toMatch(/Unresolved connections/);
  });
  it('structural issues: counts, issues and names', () => {
    const e = entry({
      id: 'wf_00000000000000b2', name: 'Bad', importability_status: 'structurally-degraded',
      workflow_health: health('library-file', { status: 'degraded', raw_connections: 39, resolved_connections: 31, unresolved_connections: 8, disconnected_nodes: 3,
        issues: [{ code: 'unresolved-connections', severity: 'warning', count: 8 }, { code: 'ambiguous-node-names', severity: 'warning', count: 2, names: ['Function'] }] }),
    });
    render(<StructureHealth entry={e} />);
    const s = screen.getByRole('region', { name: 'Workflow structure' });
    expect(s).toHaveTextContent('Minor structural issues detected');
    expect(s).toHaveTextContent('Resolved connections31');
    expect(s).toHaveTextContent('Unresolved connections8 of 39 declared');
    expect(s).toHaveTextContent('Nodes not wired3 of 5');
    expect(s).toHaveTextContent('“Function”');
  });
  it('catalog-only: says it is catalog metadata, not a locally validated file', () => {
    render(<StructureHealth entry={entry({ id: 'wf_00000000000000b3', name: 'Up', redistributable: false })} />);
    expect(screen.getByRole('region', { name: 'Workflow structure' })).toHaveTextContent('not a locally validated file');
  });
});

describe('download warnings (access preserved, truth shown)', () => {
  beforeEach(() => { resetShardCache(); vi.restoreAllMocks(); });
  const broken = () => entry({ id: 'wf_00000000000000c1', name: 'Broken', importability_status: 'structurally-broken',
    workflow_health: health('library-file', { status: 'broken', raw_connections: 12, resolved_connections: 0, unresolved_connections: 12 }) });

  it('healthy: no warning, primary Download JSON', () => {
    render(<JsonPanel entry={entry({ id: 'wf_00000000000000c0', name: 'Ok' })} sourceLabel="Zie619" />);
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.getByRole('button', { name: 'Download JSON' })).toHaveClass('btn--primary');
  });
  it('degraded: warning about unresolved connections, download unchanged', () => {
    const e = entry({ id: 'wf_00000000000000c2', name: 'Minor', importability_status: 'structurally-degraded',
      workflow_health: health('library-file', { status: 'degraded', unresolved_connections: 2, raw_connections: 6 }) });
    render(<JsonPanel entry={e} sourceLabel="Zie619" />);
    expect(screen.getByRole('note')).toHaveTextContent('This workflow contains 2 unresolved connections and may require repair before importing into n8n.');
    expect(screen.getByRole('button', { name: 'Download JSON' })).toBeInTheDocument();
  });
  it('broken: prominent warning; download stays one click away as "Download anyway" and still delivers the exact file', async () => {
    const raw = '{"nodes":[],"connections":{}}\n';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(raw));
    const created = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    render(<JsonPanel entry={broken()} sourceLabel="Zie619" />);
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent('12 of 12 connections in this file do not resolve to nodes');
    expect(note).toHaveTextContent(STATIC_DISCLAIMER);
    const btn = screen.getByRole('button', { name: 'Download anyway' });
    expect(btn).toHaveAttribute('aria-describedby', 'json-structure-warning');
    await userEvent.setup().click(btn);
    expect(await screen.findByText(/Downloaded/)).toBeInTheDocument();
    expect(await (created.mock.calls[0][0] as Blob).text()).toBe(raw);
    expect(within(screen.getByRole('region', { name: 'Workflow JSON' })).getByRole('button', { name: 'Copy JSON' })).toBeEnabled();
  });
});
