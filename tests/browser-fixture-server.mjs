// Manual failure-path QA on a separate origin. Never included in dist/.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve('dist');
const key = 'cs2-tactic-book-v1';
const controls = `<aside style="position:fixed;bottom:0;right:0;z-index:10000;background:#fff;color:#111;padding:6px;font:12px sans-serif"><a href="/fixture">隔离测试控制台</a><button id="qa-enable">模拟写满</button><button id="qa-disable">恢复写入</button></aside><script>
document.querySelector('#qa-enable').onclick=()=>{sessionStorage.setItem('qa-quota','1');};
document.querySelector('#qa-disable').onclick=()=>{sessionStorage.removeItem('qa-quota');};
const original=Storage.prototype.setItem;
Storage.prototype.setItem=function(key,value){if(this===localStorage&&key==='${key}'&&sessionStorage.getItem('qa-quota'))throw new DOMException('QA quota','QuotaExceededError');return original.call(this,key,value);};
</script>`;
const fixture = `<!doctype html><meta charset="utf-8"><title>隔离测试控制台</title><h1>仅限 127.0.0.1:4174 的测试数据</h1><p>这里不访问 4173 或已部署站点的记录。</p><button id="corrupt">写入损坏测试记录</button><button id="valid">写入有效测试记录</button><p><a href="/">打开战术本</a></p><pre id="result"></pre><script type="module">
import {seed} from '/model.js';
function show(){const result={raw:localStorage.getItem('${key}'),recoveryKeys:Object.keys(localStorage).filter(k=>k.startsWith('${key}-recovery-'))};document.querySelector('#result').textContent=JSON.stringify(result,null,2);}
document.querySelector('#corrupt').onclick=()=>{localStorage.setItem('${key}','QA-DAMAGED-原始记录');show();};
document.querySelector('#valid').onclick=()=>{localStorage.setItem('${key}',JSON.stringify(seed()));show();};show();</script>`;
http.createServer(async (req, res) => {
  try {
    const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (name === '/fixture') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(fixture); return; }
    const file = path.resolve(root, '.' + (name === '/' ? '/index.html' : name));
    if (!file.startsWith(root + path.sep)) throw new Error('Invalid path');
    let data = await readFile(file);
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
    if (name === '/') data = data.toString().replace('<script type="module"', controls + '<script type="module"');
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(4174, '127.0.0.1', () => console.log('Isolated QA: http://127.0.0.1:4174/fixture'));
