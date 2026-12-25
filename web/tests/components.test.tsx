import { Signature } from '@/components/Signature';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { WorkflowCard } from '@/components/WorkflowCard';
import { JsonPanel } from '@/components/JsonPanel';
import { resetShardCache } from '@/lib/data';
import { entry, RECORDS } from './fixtures';

vi.mock('next/link', () => ({ default: ({ href, children, ...p }: any) => <a href={href} {...p}>{children}</a> }));

describe('WorkflowCard', () => {
  it('answers what / how complex / what it connects / why interesting, without calling it quality', () => {
    render(<WorkflowCard r={RECORDS[0]} categoryLabel="AI Agents" />);
    const card = screen.getByRole('article');
    expect(within(card).getByRole('link', { name: 'Slack AI agent for support' })).toHaveAttribute('href', '/workflow/?id=wf_0000000000000001');
    expect(card).toHaveTextContent('Answers questions in Slack using OpenAI.');
    expect(card).toHaveTextContent('Advanced');
    expect(card).toHaveTextContent('OpenAI');
    expect(card).toHaveTextContent('AI Agent');
    expect(card).toHaveTextContent('Download');
    expect(card.textContent).not.toMatch(/quality/i);
  });
  it('marks catalog-only, synthetic, variants and missing descriptions', () => {
    const { rerender } = render(<WorkflowCard r={RECORDS[2]} />);
    expect(screen.getByRole('article')).toHaveTextContent('Link to source');
    expect(screen.getByRole('article')).toHaveTextContent('The author left no description.');
    rerender(<WorkflowCard r={RECORDS[3]} />);
    expect(screen.getByRole('article')).toHaveTextContent('Synthetic');
    rerender(<WorkflowCard r={RECORDS[4]} />);
    expect(screen.getByRole('article')).toHaveTextContent('+1 copy');
  });
});

describe('JsonPanel', () => {
  beforeEach(() => { resetShardCache(); vi.restoreAllMocks(); });

  it('catalog-only: links upstream, offers no JSON actions, and does not frame it as an error', () => {
    render(<JsonPanel entry={entry({ id: 'wf_0000000000000009', name: 'Docs RAG', redistributable: false })} sourceLabel="ScraperNode" />);
    expect(screen.getByText('Workflow available from original source')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View original/ })).toHaveAttribute('href', 'https://github.com/example/repo/blob/abc/workflows/x.json');
    expect(screen.getByRole('link', { name: /n8n.io template/ })).toHaveAttribute('href', 'https://n8n.io/workflows/6542');
    expect(screen.queryByRole('button', { name: /Copy JSON|Download JSON|View JSON/ })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('redistributable: view and copy use the exact library file', async () => {
    const raw = '{\n  "name": "A",\n  "nodes": []\n}\n';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(raw));
    const writeText = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<JsonPanel entry={entry({ id: 'wf_0000000000000001', name: 'A' })} sourceLabel="Zie619" />);

    await user.click(screen.getByRole('button', { name: 'View JSON' }));
    expect(await screen.findByText(/"name": "A"/)).toHaveAttribute('id', 'json-view');
    expect(fetchMock).toHaveBeenCalledWith('/data/workflows/library/00/wf_0000000000000001.json');

    await user.click(screen.getByRole('button', { name: 'Copy JSON' }));
    expect(writeText).toHaveBeenCalledWith(raw);
    expect(await screen.findByText(/copied to the clipboard/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1); // fetched once, reused
  });

  it('shows a readable error when the local JSON is unavailable', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('x', { status: 404 }));
    const user = userEvent.setup();
    render(<JsonPanel entry={entry({ id: 'wf_0000000000000002', name: 'B' })} sourceLabel="Zie619" />);
    await user.click(screen.getByRole('button', { name: 'Download JSON' }));
    expect(await screen.findByText(/responded 404/)).toBeInTheDocument();
  });
});

describe('Signature', () => {
  const path = (id: string) => render(<Signature id={id} />).container.querySelector('path')!.getAttribute('d');
  it('is stable for one record, different between records, and hidden from assistive technology', () => {
    expect(path('wf_0123456789abcdef')).toBe(path('wf_0123456789abcdef'));
    expect(path('wf_0123456789abcdef')).not.toBe(path('wf_fedcba9876543210'));
    expect(render(<Signature id="wf_0123456789abcdef" />).container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});
