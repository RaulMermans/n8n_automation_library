import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import './globals.css';
import { SiteNav } from '@/components/SiteNav';

export const metadata: Metadata = {
  title: { default: 'n8n Automation Library', template: '%s · n8n Automation Library' },
  description: 'Browse, search and download open-source n8n workflows: deduplicated, classified and traceable to their source.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, colorScheme: 'light dark' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">Skip to content</a>
        <header className="site-header">
          <div className="site-header__inner">
            <Link href="/" className="brand" aria-label="n8n Automation Library: home">
              <span className="brand__mark" aria-hidden="true"><span /><span /><span /><span /></span>
              <span>Automation Library</span>
              <span className="brand__sub">for n8n</span>
            </Link>
            <SiteNav />
          </div>
        </header>
        <main id="main">{children}</main>
        <footer className="site-footer">
          <div className="container">
            <span>Workflows remain the work of their authors; see each workflow&rsquo;s source and licence.</span>
            <span>Not affiliated with n8n GmbH · static, read-only</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
