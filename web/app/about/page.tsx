import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'About the data' };

export default function About() {
  return (
    <div className="container">
      <article className="prose">
        <p className="eyebrow">About the data</p>
        <h1>How this archive is built</h1>
        <p>
          Every workflow here comes from an open-source repository. A local, deterministic pipeline collects the files,
          removes exact duplicates, and classifies each workflow from its JSON structure. No AI model is involved. The site
          is a static read-only view of those generated files.
        </p>

        <h2 id="concepts">Five different judgements</h2>
        <table>
          <thead><tr><th>What you see</th><th>Question it answers</th><th>Made by</th></tr></thead>
          <tbody>
            <tr><td>Category, architecture, integrations, triggers</td><td>What is it and how does it work?</td><td>Deterministic classifier</td></tr>
            <tr><td>Complexity (0–100)</td><td>How technically complex is it?</td><td>Deterministic formula</td></tr>
            <tr><td>Workflow structure</td><td>Does the JSON hold together as an n8n workflow?</td><td>Static analysis of the JSON</td></tr>
            <tr><td>Discovery signal (0–100)</td><td>How promising is it to inspect first?</td><td>Deterministic formula</td></tr>
            <tr><td>Featured / curation status</td><td>Is it worth recommending?</td><td>A human curator</td></tr>
          </tbody>
        </table>

        <h2 id="discovery">The discovery signal is not a quality score</h2>
        <p>
          It adds points for characteristics that tend to make a workflow worth a look: agents, RAG, MCP, human-in-the-loop
          steps, multiple integrations, error handling, documentation. It subtracts points for cautions such as synthetic
          (machine-generated) workflows, near-duplicate variants, structural issues, very small workflows, and generic names.
          Every point is explained by the signals and cautions listed on each workflow page. It does not mean a workflow is good,
          correct or safe to run. That judgement is left to people.
        </p>

        <h2 id="structure">Workflow structure</h2>
        <p>
          Each workflow&rsquo;s JSON is checked the way n8n reads it: connections join nodes <em>by name</em>. The check counts the
          connections that resolve to a node, those that do not, and nodes that are not wired to anything. The result is shown
          as <em>Likely importable</em>, <em>Minor structural issues</em>, <em>Structural issues</em> or <em>Reference workflow</em>
          (a node sheet whose nodes are mostly unwired).
        </p>
        <p>
          This is static analysis of the file only. Nothing is executed and no n8n instance is involved, so it does not guarantee a
          workflow runs. Files are never repaired or reconnected: a workflow with structural issues stays searchable and
          downloadable, with a warning, because it can still be a useful reference. About 4,100 downloadable files from one
          upstream collection (and a copy of it in another) have connections that were rewritten or removed upstream; the site
          marks them rather than hiding them. Details: <code>docs/WORKFLOW_HEALTH.md</code> in the repository.
        </p>

        <h2 id="licensing">Downloadable vs. linked workflows</h2>
        <p>
          Workflow JSON is copied into this archive only when the source repository declares a licence that covers the files.
          Those workflows can be viewed, copied and downloaded here, unmodified except for redacted credentials.
        </p>
        <p>
          For other sources the licence situation is unclear. For example, a repository may say its templates belong to their
          original creators. Those workflows are still fully classified and searchable, but their JSON is not redistributed.
          Their page links to the original instead. This is a deliberate provenance decision, not a missing file.
        </p>

        <h2 id="variants">Copies and duplicates</h2>
        <p>
          Byte-for-byte duplicates across sources are merged into one entry, and the other copies are listed as provenance.
          Workflows that use the same nodes with the same, or at least 90% identical, settings are grouped as copies, even
          when an upstream collection renamed their nodes or damaged their connections. Browsing shows one record per group,
          and prefers a copy whose structure is intact. Nothing is deleted: every copy is listed on the record page.
        </p>

        <h2 id="synthetic">Synthetic workflows</h2>
        <p>
          One source includes machine-generated workflow variations. They stay in the catalogue for completeness, are hidden
          from browsing by default, and are always marked <em>Synthetic</em>.
        </p>

        <p style={{ marginTop: 28 }}><Link className="btn btn--primary" href="/library/">Open the archive</Link></p>
      </article>
    </div>
  );
}
