#!/usr/bin/env node
/* K线道场 — 本机小服务器
 *   node tools/serve.mjs [端口, 默认 8787]
 * 同一个 Wi-Fi 下的手机/平板也可以用屏幕上显示的地址打开。只提供本项目目录里的静态文件。 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2] || process.env.PORT || 8787);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};
const PUBLIC = /^\/(index\.html|sw\.js|manifest\.webmanifest|(css|js|icons)\/.*)?$/;

http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (!PUBLIC.test(p)) { res.writeHead(404); return res.end('not found'); }
  if (p === '/') p = '/index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}).on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `端口 ${PORT} 已被占用，换一个试试: node tools/serve.mjs ${PORT + 1}` : e.message);
  process.exit(1);
}).listen(PORT, '0.0.0.0', () => {
  console.log(`K线道场 已启动:\n  这台电脑:  http://localhost:${PORT}/`);
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) {
    if (a.family !== 'IPv4' || a.internal) continue;
    console.log(`  手机/平板: http://${a.address}:${PORT}/   (需连同一个 Wi-Fi)`);
  }
  console.log('按 Ctrl+C 停止。');
});
