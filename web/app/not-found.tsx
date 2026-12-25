import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="container" style={{ paddingTop: 48 }}>
      <div className="state">
        <h1 style={{ fontSize: 22 }}>Page not found</h1>
        <p>The page you were looking for does not exist. Open a workflow from the archive instead.</p>
        <div style={{ display: 'flex', gap: 8 }}>
          <Link className="btn btn--primary" href="/library/">Open the archive</Link>
          <Link className="btn" href="/">Home</Link>
        </div>
      </div>
    </div>
  );
}
