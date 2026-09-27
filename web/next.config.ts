import type { NextConfig } from 'next';

/**
 * Fully static export: `next build` writes plain files to web/out/. No server runtime.
 * NEXT_PUBLIC_BASE_PATH lets the site live under a sub-path (e.g. GitHub Pages project sites).
 */
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

const config: NextConfig = {
  output: 'export',
  trailingSlash: true,
  basePath,
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
};
export default config;
