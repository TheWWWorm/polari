// Local preview of the built site with Cloudflare's rules (see wrangler.jsonc): /slug serves slug.html,
// a real file is served as is, and any other path gets 404.html with a 404 status (the app still routes it).
// Usage: node scripts/serve.mjs [port]   (after `npm run build`)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'web', 'browser');
const PORT = Number(process.argv[2]) || 8765;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary',
};

// static rules from _redirects, as Cloudflare applies them before serving files
const REDIRECTS = new Map(await readFile(join(ROOT, '_redirects'), 'utf8').then((t) => t.split('\n')
  .map((l) => l.trim().split(/\s+/)).filter(([f, t]) => f?.startsWith('/') && t).map(([f, t, c]) => [f, [t, Number(c) || 302]]), () => []));

const isFile = (p) => stat(p).then((s) => s.isFile(), () => false);

createServer(async (req, res) => {
  const path = posix.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  // old map and relations links, as worker.js moves them
  const [, detailPage, detail] = /^(\/(?:ru|en)\/(?:map|relations))\?(?:p|id)=([^&]+)/.exec(req.url) ?? [];
  if (detail) return void res.writeHead(301, { Location: `${detailPage}#${detail}` }).end();
  const redirect = REDIRECTS.get(path.replace(/\/$/, '') || '/');
  if (redirect) {
    const { search } = new URL(req.url, 'http://x');
    res.writeHead(redirect[1], { Location: redirect[0] + search }).end();
    return;
  }
  const file = join(ROOT, path);
  let target = join(ROOT, path === '/' ? 'index.html' : '404.html');
  if (path !== '/' && (await isFile(file))) target = file;
  else if (path !== '/' && (await isFile(file.replace(/\/$/, '') + '.html'))) target = file.replace(/\/$/, '') + '.html';
  else if (path !== '/' && (await isFile(join(file, 'index.html')))) target = join(file, 'index.html');
  // old section addresses move to their article, as worker.js does
  const old = target.endsWith('404.html') && /^(?:\/(ru|en))?\/([^/]+)\/(h-[^/]*)\/?$/.exec(path);
  if (old && (await isFile(join(ROOT, old[1] ?? 'ru', old[2] + '.html')))) {
    res.writeHead(301, { Location: `/${old[1] ?? 'ru'}/${old[2]}#${encodeURIComponent(old[3])}` }).end();
    return;
  }
  try {
    const body = await readFile(target);
    res.writeHead(target.endsWith('404.html') && !path.endsWith('404.html') ? 404 : 200, { 'Content-Type': TYPES[extname(target)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(500).end();
  }
}).listen(PORT, '127.0.0.1', () => console.log(`http://localhost:${PORT}`));
