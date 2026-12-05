#!/usr/bin/env node
/* K线道场 — 抓取/更新内置的历史行情
 *   node tools/fetch-data.mjs            更新全部
 *   node tools/fetch-data.mjs es5 btc5   只更新指定品种
 *
 * 数据来自公开接口 (Yahoo Finance 图表接口、币安公开行情), 只用于个人学习复盘。
 * 5 分钟数据接口最多给最近 60 天, 所以每次运行会把新数据「合并」进已有文件, 越攒越多。
 * 生成 js/data/market/<id>.js 和 js/data/market/index.js。 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'js/data/market');
const UA = 'Mozilla/5.0';   // 接口对「像浏览器但没有 cookie」的请求头会限流, 用最简单的反而稳

/* rth: 只保留常规交易时段 [开始分钟, 结束分钟) (交易所当地时间)。Al Brooks 的 5 分钟图就是 9:30–16:15, 每天 81 根。 */
const SETS = [
  { id: 'es5', src: 'yahoo', sym: 'ES=F', name: '标普500期货 ES', group: '日内 · 5分钟', tf: 5, interval: '5m', range: '60d', rth: [570, 975], digits: 2, tick: 0.25, session: true, maxBars: 81 * 400 },
  { id: 'nq5', src: 'yahoo', sym: 'NQ=F', name: '纳指100期货 NQ', group: '日内 · 5分钟', tf: 5, interval: '5m', range: '60d', rth: [570, 975], digits: 2, tick: 0.25, session: true, maxBars: 81 * 400 },
  { id: 'btc5', src: 'binance', sym: 'BTCUSDT', name: '比特币 BTC/USDT', group: '加密货币', tf: 5, interval: '5m', want: 9000, digits: 1, tick: 0.1, maxBars: 30000 },
  { id: 'btc60', src: 'binance', sym: 'BTCUSDT', name: '比特币 BTC/USDT', group: '加密货币', tf: 60, interval: '1h', want: 9000, digits: 1, tick: 0.1, maxBars: 30000 },
  { id: 'eth15', src: 'binance', sym: 'ETHUSDT', name: '以太坊 ETH/USDT', group: '加密货币', tf: 15, interval: '15m', want: 8000, digits: 2, tick: 0.01, maxBars: 30000 },
  { id: 'spx-d', src: 'yahoo', sym: '^GSPC', name: '标普500指数', group: '日线', tf: 1440, interval: '1d', range: '10y', digits: 2, tick: 0.01 },
  { id: 'ndx-d', src: 'yahoo', sym: '^NDX', name: '纳斯达克100指数', group: '日线', tf: 1440, interval: '1d', range: '10y', digits: 2, tick: 0.01 },
  { id: 'sh-d', src: 'yahoo', sym: '000001.SS', name: '上证指数', group: '日线', tf: 1440, interval: '1d', range: '10y', digits: 2, tick: 0.01 },
  { id: 'gold-d', src: 'yahoo', sym: 'GC=F', name: '黄金期货', group: '日线', tf: 1440, interval: '1d', range: '10y', digits: 1, tick: 0.1 },
  { id: 'oil-d', src: 'yahoo', sym: 'CL=F', name: '原油期货', group: '日线', tf: 1440, interval: '1d', range: '10y', digits: 2, tick: 0.01, minPrice: 5 },
  { id: 'eurusd-d', src: 'yahoo', sym: 'EURUSD=X', name: '欧元/美元', group: '日线', tf: 1440, interval: '1d', range: '10y', digits: 5, tick: 0.0001 },
  { id: 'aapl-d', src: 'yahoo', sym: 'AAPL', name: '苹果 AAPL', group: '日线', tf: 1440, interval: '1d', range: '10y', digits: 2, tick: 0.01 },
  { id: 'nvda-d', src: 'yahoo', sym: 'NVDA', name: '英伟达 NVDA', group: '日线', tf: 1440, interval: '1d', range: '10y', digits: 2, tick: 0.01 },
  { id: 'tsla-d', src: 'yahoo', sym: 'TSLA', name: '特斯拉 TSLA', group: '日线', tf: 1440, interval: '1d', range: '10y', digits: 2, tick: 0.01 },
  { id: 'moutai-d', src: 'yahoo', sym: '600519.SS', name: '贵州茅台', group: '日线', tf: 1440, interval: '1d', range: '10y', digits: 2, tick: 0.01 }
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJSON(url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (res.ok) return await res.json();
      if (res.status === 404) throw new Error('404 ' + url);
      console.warn(`  HTTP ${res.status}, 重试…`);
    } catch (e) {
      if (attempt === 3) throw e;
      console.warn('  ' + e.message + ', 重试…');
    }
    await sleep(1200 * (attempt + 1));
  }
  throw new Error('请求失败: ' + url);
}

/* 把 UTC 秒 → 「交易所当地的墙上时间」折算成的分钟数 (当作 UTC 存)。这样页面上不用再管时区和夏令时。 */
const fmtCache = {};
function localMinutes(sec, tz) {
  const f = fmtCache[tz] || (fmtCache[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }));
  const p = {};
  for (const x of f.formatToParts(new Date(sec * 1000))) p[x.type] = Number(x.value);
  return Math.floor(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) / 60000);
}

async function fromYahoo(s) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s.sym)}?interval=${s.interval}&range=${s.range}&includePrePost=false`;
  const j = await getJSON(url);
  const r = j.chart && j.chart.result && j.chart.result[0];
  if (!r || !r.timestamp) throw new Error('没有数据: ' + s.sym);
  const tz = r.meta.exchangeTimezoneName || 'UTC';
  const q = r.indicators.quote[0];
  const now = Date.now() / 1000;
  const bars = [];
  for (let i = 0; i < r.timestamp.length; i++) {
    const ts = r.timestamp[i];
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
    if (o == null || h == null || l == null || c == null) continue;
    if (!(o > 0 && h > 0 && l > 0 && c > 0)) continue;
    if (s.minPrice && l < s.minPrice) continue;
    let t = localMinutes(ts, tz);
    if (s.tf < 1440) {
      if (ts % (s.tf * 60) !== 0) continue;           // 不是整 5 分钟的 (接口末尾的「当前价」)
      if (ts + s.tf * 60 > now) continue;              // 还没走完的那根
      const m = ((t % 1440) + 1440) % 1440;
      if (s.rth && (m < s.rth[0] || m >= s.rth[1])) continue;
    } else {
      if (ts + 20 * 3600 > now) continue;              // 今天这根日线可能还没收盘
      t = Math.floor(t / 1440) * 1440;
    }
    bars.push({ t, o, h, l, c });
  }
  return bars;
}

async function fromBinance(s) {
  const out = [];
  let end = Date.now();
  while (out.length < s.want) {
    const url = `https://data-api.binance.vision/api/v3/klines?symbol=${s.sym}&interval=${s.interval}&limit=1000&endTime=${end}`;
    const rows = await getJSON(url);
    if (!rows.length) break;
    const chunk = [];
    for (const k of rows) {
      if (k[6] > Date.now()) continue;                  // 未收盘
      chunk.push({ t: Math.floor(k[0] / 60000), o: +k[1], h: +k[2], l: +k[3], c: +k[4] });
    }
    out.unshift(...chunk);
    end = rows[0][0] - 1;
    if (rows.length < 1000) break;
    await sleep(250);
  }
  return out;
}

/* ---------- 编码: 整数化 + 差分, 文件小一半以上 ---------- */
function encode(s, bars) {
  const k = Math.pow(10, s.digits);
  const R = x => Math.round(x * k);
  const d = [];
  let pt = 0;
  for (const b of bars) {
    const o = R(b.o), c = R(b.c);
    const h = Math.max(R(b.h), o, c), l = Math.min(R(b.l), o, c);
    d.push(b.t - pt, o, h - o, o - l, c - o);
    pt = b.t;
  }
  return d;
}
function decode(set) {
  const k = Math.pow(10, set.digits), d = set.d, bars = [];
  let t = 0;
  for (let i = 0; i < d.length; i += 5) {
    t += d[i];
    const o = d[i + 1];
    bars.push({ t, o: o / k, h: (o + d[i + 2]) / k, l: (o - d[i + 3]) / k, c: (o + d[i + 4]) / k });
  }
  return bars;
}
function loadExisting(id) {
  const file = path.join(OUT, id + '.js');
  if (!fs.existsSync(file)) return [];
  let got = null;
  try {
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), { PA: { market: { put(x) { got = x; } } } });
  } catch { return []; }
  return got ? decode(got) : [];
}

function clean(s, bars) {
  // 去重、排序, 去掉明显的坏点 (单根振幅超过价格的 40%)
  const m = new Map();
  for (const b of bars) m.set(b.t, b);
  let out = [...m.values()].sort((a, b) => a.t - b.t);
  out = out.filter(b => b.h >= b.l && (b.h - b.l) / b.c < 0.4);
  if (s.maxBars && out.length > s.maxBars) out = out.slice(out.length - s.maxBars);
  return out;
}

const pad = n => (n < 10 ? '0' : '') + n;
const ymd = t => { const d = new Date(t * 60000); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const only = process.argv.slice(2);
  const indexFile = path.join(OUT, 'index.js');
  let index = [];
  if (fs.existsSync(indexFile)) {
    try { vm.runInNewContext(fs.readFileSync(indexFile, 'utf8'), { PA: { market: { setIndex(x) { index = x; } } } }); } catch { index = []; }
  }
  const byId = new Map(index.map(x => [x.id, x]));
  let failed = 0;

  for (const s of SETS) {
    if (only.length && !only.includes(s.id)) continue;
    process.stdout.write(`${s.id.padEnd(10)} ${s.name} … `);
    try {
      const fresh = s.src === 'yahoo' ? await fromYahoo(s) : await fromBinance(s);
      const old = loadExisting(s.id);
      const bars = clean(s, old.concat(fresh));
      if (bars.length < 200) throw new Error('数据太少 (' + bars.length + ')');
      const set = { id: s.id, digits: s.digits, d: encode(s, bars) };
      fs.writeFileSync(path.join(OUT, s.id + '.js'), `/* ${s.name} ${s.interval} — 由 tools/fetch-data.mjs 生成, 请勿手改 */\nPA.market.put(${JSON.stringify(set)});\n`);
      byId.set(s.id, { id: s.id, name: s.name, group: s.group, tf: s.tf, session: !!s.session, digits: s.digits, tick: s.tick, n: bars.length, from: ymd(bars[0].t), to: ymd(bars[bars.length - 1].t) });
      console.log(`${bars.length} 根  ${ymd(bars[0].t)} ~ ${ymd(bars[bars.length - 1].t)}` + (old.length ? `  (原有 ${old.length})` : ''));
    } catch (e) {
      failed++;
      console.log('失败: ' + e.message);
    }
    await sleep(400);
  }

  const order = SETS.map(s => s.id);
  const list = [...byId.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  fs.writeFileSync(indexFile, `/* 内置行情清单 — 由 tools/fetch-data.mjs 生成 */\nPA.market.setIndex(${JSON.stringify(list, null, 1)});\n`);
  console.log(`\n清单已更新: ${list.length} 个品种` + (failed ? `, ${failed} 个失败 (保留旧数据)` : ''));
  process.exit(failed && !list.length ? 1 : 0);
}
main();
