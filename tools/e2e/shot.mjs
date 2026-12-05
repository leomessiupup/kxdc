/* 截一张图:  node shot.mjs <路由> <文件名> [宽] [高] [dark] [full]
 *   node shot.mjs figs/s1 figs-s1 1400 900 "" full */
import { launch, BASE, shot, sleep } from './lib.mjs';
const [hash = 'learn', name = 'shot', w = '1280', h = '860', dark = '', full = ''] = process.argv.slice(2);
const { browser, page, errors } = await launch({ width: +w, height: +h, deviceScaleFactor: +w < 500 ? 2 : 1, isMobile: +w < 500, hasTouch: +w < 500 }, { dark: dark === 'dark' });
await page.goto(BASE + '/?nosw#/' + hash, { waitUntil: 'networkidle0' });
await sleep(500);
console.log(await shot(page, name, full === 'full'));
if (errors.length) console.log('errors:\n  ' + errors.join('\n  '));
await browser.close();
