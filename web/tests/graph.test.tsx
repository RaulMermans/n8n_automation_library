import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GraphPanel } from '@/components/graph/GraphPanel';
import { NodeInspector } from '@/components/graph/NodeInspector';
import { StructureOutline } from '@/components/graph/StructureOutline';
import { CuratedCard, WorkflowCard } from '@/components/WorkflowCard';
import { resetShardCache } from '@/lib/data';
import { buildGraph, functionalRawNodes, structureOutline } from '../../src/graph/index';
import { entry, RECORDS } from './fixtures';
import type { CuratedWorkflow } from '@/lib/types';

vi.mock('next/link', () => ({ default: ({ href, children, ...p }: any) => <a href={href} {...p}>{children}</a> }));
// the canvas itself (React Flow) is exercised in the browser verification; here it is a stub
vi.mock('next/dynamic', () => ({ default: () => (props: { graph: { nodes: unknown[] } }) => <div data-testid="canvas">{props.graph.nodes.length} nodes drawn</div> }));

const fx = (f: string) => readFileSync(join(import.meta.dirname, '../../tests/fixtures', f), 'utf8');

describe('GraphPanel', () => {
  beforeEach(() => { resetShardCache(); vi.restoreAllMocks(); });

  it('catalog-only: explains the intentional absence and fetches nothing', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<GraphPanel entry={entry({ id: 'wf_0000000000000009', name: 'Docs RAG', redistributable: false })} />);
    expect(screen.getByText(/Visual graph unavailable because this workflow is referenced from its original source rather than redistributed in this library/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByTestId('canvas')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('downloadable: builds the graph from the library JSON with summary and accessible structure', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(fx('rag.json')));
    render(<GraphPanel entry={entry({ id: 'wf_0000000000000001', name: 'RAG' })} />);
    expect(await screen.findByTestId('canvas')).toHaveTextContent('5 nodes drawn');
    expect(fetchSpy).toHaveBeenCalledWith('/data/workflows/library/00/wf_0000000000000001.json');
    expect(screen.getByText('AI agent + vector retrieval + tool calling')).toBeInTheDocument();
    const structure = screen.getByRole('region', { name: 'Workflow structure' });
    expect(within(structure).getAllByRole('listitem').length).toBeGreaterThanOrEqual(2);
    expect(structure).toHaveTextContent('uses Qdrant vector store, OpenAI model'); // sub-nodes listed by node name
  });

  it('never fabricates unresolved edges: counts them and lists each with its cause', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(fx('graph-broken.json')));
    render(<GraphPanel entry={entry({ id: 'wf_0000000000000002', name: 'Broken', importability_status: 'structurally-broken' })} />);
    expect(await screen.findByTestId('canvas')).toHaveTextContent('3 nodes drawn');
    expect(screen.getByText(/2 of 2 connections do not resolve/)).toBeInTheDocument();
    const list = screen.getByText(/Show unresolved connections/).closest('details')!;
    expect(list).toHaveTextContent('Fetch → error-handler-xyz · target node does not exist');
    expect(list).toHaveTextContent('id-start → Fetch · refers to a node id, not a name');
  });

  it('surfaces duplicate node names as ambiguity instead of picking a node', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(fx('health-duplicate-names.json')));
    render(<GraphPanel entry={entry({ id: 'wf_0000000000000003', name: 'Dup', importability_status: 'structurally-broken' })} />);
    expect((await screen.findByText(/Ambiguous node names/)).closest('.notice')).toHaveTextContent('“Function” is used by more than one node. 2 connections to this name cannot be attributed to a single node and are not drawn.');
    expect(screen.queryByText(/do not resolve/)).toBeNull(); // the remaining unresolved entries are all ambiguity: one notice, not two
    expect(screen.getByText(/Show ambiguous connections/).closest('details')).toHaveTextContent('Webhook → Function · name shared by several nodes');
  });

  it('empty connections: says so plainly', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(fx('health-batch-empty.json')));
    render(<GraphPanel entry={entry({ id: 'wf_0000000000000004', name: 'Stripped', importability_status: 'structurally-broken' })} />);
    expect(await screen.findByText(/No connections\./)).toBeInTheDocument();
  });
});

describe('NodeInspector', () => {
  it('shows sanitised parameters and credential types only', () => {
    const wf = JSON.parse(fx('graph-secrets.json'));
    const graph = buildGraph(wf);
    const raw = functionalRawNodes(wf);
    const api = graph.nodes.find((n) => n.name === 'Call API')!;
    render(<NodeInspector graph={graph} raw={raw} nodeId={api.id} onSelect={() => {}} onClose={() => {}} />);
    const panel = screen.getByRole('region', { name: 'Selected node' });
    expect(panel).toHaveTextContent('Requires httpHeaderAuth');
    for (const secret of ['Raul personal key', 'hunter2', 'SECRET123', 'abcdefghijklmnopqrstuvwxyz0123', 'tok_live', 'sk-proj']) expect(panel.textContent).not.toContain(secret);
    expect(within(panel).getAllByText('[redacted]').length).toBeGreaterThanOrEqual(3);
    expect(within(panel).queryAllByRole('link')).toHaveLength(0); // URLs are text, never followed
    expect(panel).toHaveTextContent('Incoming');
  });
});

describe('StructureOutline', () => {
  it('renders branches, joins and unconnected nodes as lists; buttons select nodes', async () => {
    const outline = structureOutline(buildGraph(JSON.parse(fx('graph-loop.json'))));
    const onSelect = vi.fn();
    render(<StructureOutline outline={outline} onSelect={onSelect} />);
    expect(screen.getByText('If true')).toBeInTheDocument();
    expect(screen.getByText('If false')).toBeInTheDocument();
    expect(screen.getByText(/continues at step/)).toBeInTheDocument();
    expect(screen.getByText('Not connected (1)')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Trigger' }));
    expect(onSelect).toHaveBeenCalledWith('n0');
  });
  it('says so when nothing is connected', () => {
    render(<StructureOutline outline={{ flows: [], unconnected: [{ name: 'A', role: 'Set' }], truncated: false }} />);
    expect(screen.getByText(/not wired together/)).toBeInTheDocument();
  });
});

describe('Featured vs High Signal', () => {
  const curated: CuratedWorkflow = {
    id: 'wf_00000000000000aa', name: 'Curated agent', description: 'd', primary_category: 'ai-agents', complexity: 'advanced', discovery_score: 40,
    integrations: ['Slack'], architecture: ['ai-agent'], source_id: 'zie619', redistributable: true, synthetic: false, importability: 'likely-importable',
    curation: { status: 'featured', featured: true, quality_score: 9, why_saved: 'Clean pattern' },
  };
  it('a featured workflow with a structural issue shows both truths; the human label is never removed', () => {
    render(<CuratedCard w={{ ...curated, importability: 'structurally-broken' }} />);
    const card = screen.getByRole('article');
    expect(card).toHaveTextContent('Featured by a curator');
    expect(card).toHaveTextContent('Structural issues');
  });
  it('curated cards carry the human label and no machine score headline', () => {
    render(<CuratedCard w={curated} />);
    const card = screen.getByRole('article');
    expect(card).toHaveTextContent('Featured by a curator');
    expect(card).toHaveTextContent('Clean pattern');
    expect(card).toHaveTextContent('curator 9/10');
    expect(card.textContent).not.toMatch(/signal/i);
    expect(card.className).toContain('card--featured');
  });
  it('machine cards carry a record number, no score, and only show "Featured" when a human set it', () => {
    const { rerender } = render(<WorkflowCard r={RECORDS[0]} />);
    expect(screen.getByRole('article')).toHaveTextContent('Record 0000-0000');
    expect(screen.getByRole('article').textContent).not.toMatch(/Featured/);
    rerender(<WorkflowCard r={RECORDS[5]} />); // featured: true, curation_status recommended
    expect(screen.getByRole('article')).toHaveTextContent('★ Featured');
  });
});
