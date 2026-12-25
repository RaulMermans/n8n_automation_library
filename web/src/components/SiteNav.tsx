'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [['/library/', 'Archive', ''], ['/about/', 'About', ' the data']] as const;

export function SiteNav() {
  const path = usePathname();
  return (
    <nav className="site-nav" aria-label="Main">
      {LINKS.map(([href, label, long]) => (
        <Link key={href} href={href} aria-current={path?.startsWith(href.replace(/\/$/, '')) ? 'page' : undefined}>{label}{long && <span className="long">{long}</span>}</Link>
      ))}
    </nav>
  );
}
