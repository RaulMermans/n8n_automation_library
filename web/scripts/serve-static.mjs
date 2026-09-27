/**
 * Minimal static file server for verifying web/out/ (stands in for any static host). gzip for text assets.
 * Usage: npm run serve [-- --port 4173]   (not used in production)
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { join, extname, normalize, dirname } from 'node:path';
import { createGzip } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(dirname(fileURLToPath(import.meta.url))), 'out');
const port = Number(process.argv[process.argv.indexOf('--port') + 1]) || 4173;
const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.ico': 'image/x-icon' };

createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (base && p.startsWith(base)) p = p.slice(base.length) || '/';
  let file = normalize(join(OUT, p));
  if (!file.startsWith(OUT)) { res.writeHead(403).end(); return; }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) { file = join(OUT, '404.html'); res.statusCode = 404; }
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  res.setHeader('Content-Type', type);
  if (/gzip/.test(req.headers['accept-encoding'] ?? '') && /text|json|javascript|svg/.test(type)) {
    res.setHeader('Content-Encoding', 'gzip');
    createReadStream(file).pipe(createGzip()).pipe(res);
  } else createReadStream(file).pipe(res);
}).listen(port, () => console.log(`serving web/out on http://localhost:${port}${base}/`));
