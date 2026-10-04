import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildSite } from '../scripts/build-site.mjs';
import { publicConfig } from './config.js';

const config = publicConfig({ url: process.env.CS2_SUPABASE_URL, key: process.env.CS2_SUPABASE_PUBLISHABLE_KEY });
await buildSite(config);
const root = fileURLToPath(new URL('../.output/public/', import.meta.url));
const port = Number(process.argv[process.argv.indexOf('--port') + 1]) || 4175;
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const connect = config.enabled ? `${config.url} ${config.url.replace(/^http/, 'ws')}` : '';
const headers = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ${connect}; img-src 'self' data:; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'`,
};
http.createServer(async (req, res) => {
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, headers); res.end(); return; }
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { res.writeHead(400, headers); res.end(); return; }
  if (pathname === '/public-config.json') {
    res.writeHead(200, { ...headers, 'Content-Type': 'application/json' });
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify(config)); return;
  }
  const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  const type = types[path.extname(file)];
  if (!file.startsWith(root) || !type) { res.writeHead(404, headers); res.end('Not found'); return; }
  try {
    const data = await readFile(file);
    res.writeHead(200, { ...headers, 'Content-Type': type }); res.end(req.method === 'HEAD' ? undefined : data);
  } catch { res.writeHead(500, headers); res.end('Unavailable'); }
}).listen(port, '127.0.0.1', () => console.log(`Local: http://127.0.0.1:${port}/ (${config.enabled ? 'configured' : 'not configured'})`));
