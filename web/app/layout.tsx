import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import './globals.css';
import { SiteNav } from '@/components/SiteNav';
import { DisplaySettings } from '@/components/DisplaySettings';

export const metadata: Metadata = {
  title: { default: 'Automation Archive for n8n', template: '%s · Automation Archive for n8n' },
  description: 'Browse, search and download open-source n8n workflows: deduplicated, classified and traceable to their source.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, colorScheme: 'dark light' };

/** Applies saved reader preferences before first paint (no flash). Defaults: night theme, effects on. */
const PREFS_SCRIPT = `(function(){var h=document.documentElement;['theme','text','fx'].forEach(function(k){try{var v=localStorage.getItem('archive-'+k);if(v)h.dataset[k]=v}catch(e){}})})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="night" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: PREFS_SCRIPT }} /></head>
      <body>
        <a className="skip-link" href="#main">Skip to content</a>
        <header className="site-header">
          <div className="site-header__inner">
            <Link href="/" className="brand" aria-label="Automation Archive for n8n: home">
              <span className="brand__mark" aria-hidden="true"><span /><span /><span /><span /></span>
              <span>Automation Archive</span>
              <span className="brand__sub">for n8n</span>
            </Link>
            <SiteNav />
            <DisplaySettings />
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
