import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildCollaboration } from './build.mjs';
import { publicConfig } from './config.js';

const config = publicConfig({ url: process.env.CS2_SUPABASE_URL, key: process.env.CS2_SUPABASE_PUBLISHABLE_KEY });
await buildCollaboration();
const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['../.collaboration-build/app.js', 'text/javascript; charset=utf-8'],
};
const connect = config.enabled ? `${config.url} ${config.url.replace(/^http/, 'ws')}` : '';
const headers = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': `default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' ${connect}; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
};
http.createServer(async (req, res) => {
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, headers); res.end(); return; }
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/public-config.json') {
    res.writeHead(200, { ...headers, 'Content-Type': 'application/json' });
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify(config)); return;
  }
  const file = files[pathname];
  if (!file) { res.writeHead(404, headers); res.end('Not found'); return; }
  try {
    const data = await readFile(fileURLToPath(new URL(file[0], import.meta.url)));
    res.writeHead(200, { ...headers, 'Content-Type': file[1] }); res.end(req.method === 'HEAD' ? undefined : data);
  } catch { res.writeHead(500, headers); res.end('Unavailable'); }
}).listen(4175, '127.0.0.1', () => console.log(`Collaboration: http://127.0.0.1:4175/ (${config.enabled ? 'configured' : 'not configured'})`));
