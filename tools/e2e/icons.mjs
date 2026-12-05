/* 把 icons/icon.svg 渲染成 PWA 需要的几张 PNG。 node tools/e2e/icons.mjs */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const svg = fs.readFileSync(path.join(ROOT, 'icons/icon.svg'), 'utf8');
const { browser, page } = await launch({ width: 600, height: 600 });
async function render(name, size, maskable) {
  await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
  // 可遮罩图标: 四周留出安全边距, 底色铺满
  const inner = maskable ? `<div style="width:100%;height:100%;background:#1e1c17;display:flex;align-items:center;justify-content:center"><div style="width:74%;height:74%">${svg}</div></div>` : svg;
  await page.setContent(`<html><body style="margin:0;background:transparent;width:${size}px;height:${size}px">${inner}</body></html>`);
  await page.evaluate(() => { const s = document.querySelector('svg'); s.setAttribute('width', '100%'); s.setAttribute('height', '100%'); s.style.display = 'block'; });
  await page.screenshot({ path: path.join(ROOT, 'icons', name), omitBackground: true });
  console.log('✓', name);
}
await render('icon-180.png', 180, true);
await render('icon-192.png', 192);
await render('icon-512.png', 512);
await render('icon-maskable-512.png', 512, true);
await browser.close();
