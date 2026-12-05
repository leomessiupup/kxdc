/* K线道场 — 浏览器测试的公共部分 (用本机 Chrome) */
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
export const BASE = process.env.BASE || 'http://localhost:8787';
export const SHOTS = fileURLToPath(new URL('./shots/', import.meta.url));   // 路径里有中文, 不能直接用 .pathname
fs.mkdirSync(SHOTS, { recursive: true });

export async function launch(viewport, opt = {}) {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--no-first-run', '--hide-scrollbars']
  });
  const page = await browser.newPage();
  await page.setViewport(viewport || { width: 1280, height: 860, deviceScaleFactor: 1 });
  if (opt.dark) await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('response', r => { if (r.status() >= 400) errors.push('http ' + r.status() + ': ' + r.url()); });
  return { browser, page, errors };
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function shot(page, name, full) { const p = SHOTS + name + '.png'; await page.screenshot({ path: p, fullPage: !!full }); return p; }
export async function tap(page, sel) { await page.waitForSelector(sel, { timeout: 8000 }); await page.evaluate(s => document.querySelector(s).click(), sel); }
export async function go(page, hash, wait = 350) {
  await page.evaluate(h => { location.hash = '#/' + h; }, hash);
  await sleep(wait);
}
export const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
