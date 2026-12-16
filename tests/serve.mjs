// A tiny local copy of GitHub Pages for the tests: folders answer with their index.html,
// unknown paths answer 404 with 404.html. No caching, nothing from another host.
// { rewrite: true } adds the hand-set Cloudflare rewrite rules: /i/* answers 200 with i/index.html (brief taste-test-loose-ends),
// /e/* with e/index.html (brief event-pages-and-own-changes).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

export const root = process.env.SITE_ROOT || fileURLToPath(new URL('..', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain', '.json': 'application/json', '.ico': 'image/x-icon', '.ics': 'text/calendar',
};
const hidden = /^\/(\.|node_modules|tests|scripts|_legal|package|security-headers)/;
// every answer carries the headers Cloudflare adds live (security-headers.json), so the tests see what visitors get.
// upgrade-insecure-requests is dropped locally: it would send the plain-http test server's own requests to https.
const security = Object.fromEntries(Object.entries(JSON.parse(readFileSync(new URL('../security-headers.json', import.meta.url), 'utf8')))
  .filter(([k]) => k !== '_').map(([k, v]) => [k, v.replace(/;\s*upgrade-insecure-requests/, '')]));

async function file(path) {
  try {
    const s = await stat(path);
    if (s.isDirectory()) return file(join(path, 'index.html'));
    return { path, body: await readFile(path) };
  } catch { return null; }
}

export function serve(port = 0, { rewrite = false } = {}) {
  const server = createServer(async (req, res) => {
    let url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (rewrite && /^\/i\/./.test(url)) url = '/i/';
    if (rewrite && /^\/e\/./.test(url)) url = '/e/';
    if (url.endsWith('/') === false && !extname(url)) {
      const dir = await file(join(root, url, 'index.html'));
      if (dir) { res.writeHead(301, { location: url + '/' }); return res.end(); }
    }
    const safe = normalize(url).replace(/^(\.\.[/\\])+/, '');
    const hit = hidden.test(safe) ? null : await file(join(root, safe));
    if (!hit) {
      const nf = await file(join(root, '404.html'));
      res.writeHead(404, { ...security, 'content-type': types['.html'] });
      return res.end(nf ? nf.body : 'not found');
    }
    res.writeHead(200, { ...security, 'content-type': types[extname(hit.path)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(hit.body);
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok({ server, base: `http://127.0.0.1:${server.address().port}` })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { base } = await serve(Number(process.argv[2]) || 8000);
  console.log(`serving the site at ${base}`);
}
