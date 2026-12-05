#!/usr/bin/env node
/* K线道场 — 引擎单元测试 (不需要浏览器):  node tools/test/run.mjs
 * 覆盖: 行情数据完整性、均线/K线分类/数K线、合成行情、示意图脚本、撮合引擎、课程内容格式。 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const load = f => vm.runInThisContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f });
['js/util.js', 'js/ta.js', 'js/gen.js', 'js/fig.js', 'js/sim.js', 'js/market.js'].forEach(load);
const PA = globalThis.PA;

let pass = 0, fail = 0;
function ok(cond, name, detail) {
  if (cond) pass++;
  else { fail++; console.log('  ✗ ' + name + (detail ? '  → ' + detail : '')); }
}
function eq(a, b, name) { ok(Math.abs(a - b) < 1e-9, name, `得到 ${a}, 期望 ${b}`); }
function section(s) { console.log('· ' + s); }
const B = (o, h, l, c) => ({ t: 0, o, h, l, c });

/* ---------- 行情数据 ---------- */
section('内置行情');
load('js/data/market/index.js');
ok(PA.market.index.length >= 10, '清单里至少 10 个品种', String(PA.market.index.length));
for (const m of PA.market.index) {
  let got = null;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/data/market', m.id + '.js'), 'utf8'), { PA: { market: { put(x) { got = x; } } } });
  const bars = PA.market.decode(got);
  ok(bars.length === m.n, m.id + ' 根数与清单一致', `${bars.length} vs ${m.n}`);
  let bad = 0, order = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (!(b.h >= b.o && b.h >= b.c && b.l <= b.o && b.l <= b.c && b.l > 0)) bad++;
    if (i && b.t <= bars[i - 1].t) order++;
  }
  ok(bad === 0, m.id + ' 每根K线 高≥开收≥低', bad + ' 根有问题');
  ok(order === 0, m.id + ' 时间严格递增', order + ' 处乱序');
  if (m.session) {
    const days = PA.ta.days(bars);
    const full = days.filter(d => d.e - d.s === 81).length;
    ok(full / days.length > 0.8, m.id + ' 多数交易日是 81 根 (9:30–16:15)', `${full}/${days.length}`);
    const first = new Date(bars[days[1].s].t * 60000);
    ok(first.getUTCHours() === 9 && first.getUTCMinutes() === 30, m.id + ' 每天从 9:30 开始', first.toISOString());
  }
}

/* ---------- 读图计算 ---------- */
section('均线 / K线分类 / 数K线');
{
  const flat = Array.from({ length: 30 }, () => B(10, 11, 9, 10));
  eq(PA.ta.ema(flat, 20)[29], 10, '横盘的 EMA 等于价格');
  const up = Array.from({ length: 60 }, (_, i) => B(i, i + 1.2, i - 0.2, i + 1));
  const e = PA.ta.ema(up, 20);
  ok(e[59] < up[59].c && e[59] > up[40].c, '上涨时 EMA 在价格下方跟随');

  const bars = [B(10, 12, 9, 11), B(11, 11.8, 9.5, 10), B(10, 13, 8.5, 12.8), B(12.8, 13, 12, 12.1), B(12, 16, 11.9, 15.9)];
  ok(PA.ta.bar(bars, 1).inside, '内包线');
  ok(PA.ta.bar(bars, 2).outside, '外包线');
  ok(PA.ta.bar(bars, 2).kind === 'bullStrong', '强多头趋势K线', PA.ta.bar(bars, 2).kind);
  ok(PA.ta.bar([B(10, 12, 8, 10.2)], 0).kind === 'doji', '十字星');
  ok(PA.ta.bar([B(12, 12.1, 8, 8.2)], 0).kind === 'bearStrong', '强空头趋势K线');

  // 上涨 → 两段式回调 → 应该依次标出 H1、H2
  const seq = [];
  let p = 100;
  for (let i = 0; i < 8; i++) { seq.push(B(p, p + 2.1, p - 0.1, p + 2)); p += 2; }      // 0-7 上涨
  seq.push(B(p, p + 0.2, p - 1.5, p - 1.2)); p -= 1.2;                                   // 8 回落 (高点更低)
  seq.push(B(p, p + 0.1, p - 1.2, p - 1)); p -= 1;                                       // 9 回落
  seq.push(B(p, p + 1.4, p - 0.2, p + 0.6)); p += 0.6;                                   // 10 高过前一根 → H1
  seq.push(B(p, p + 0.2, p - 1.6, p - 1.4)); p -= 1.4;                                   // 11 再回落
  seq.push(B(p, p + 0.1, p - 0.9, p - 0.6)); p -= 0.6;                                   // 12
  seq.push(B(p, p + 1.3, p - 0.1, p + 1.2)); p += 1.2;                                   // 13 → H2
  for (let i = 0; i < 4; i++) { seq.push(B(p, p + 2.1, p - 0.1, p + 2)); p += 2; }      // 新高, 计数清零
  const cnt = PA.ta.counts(seq);
  ok(cnt.H[10] === 1, '识别 H1', JSON.stringify(cnt.H));
  ok(cnt.H[13] === 2, '识别 H2', JSON.stringify(cnt.H));
  ok(cnt.H.slice(14).every(x => x === 0), '创新高后不再乱标');
  // 镜像: 下跌中的 L1、L2
  const inv = seq.map(b => B(300 - b.o, 300 - b.l, 300 - b.h, 300 - b.c));
  const c2 = PA.ta.counts(inv);
  ok(c2.L[10] === 1 && c2.L[13] === 2, '镜像识别 L1 / L2', JSON.stringify(c2.L));

  const days = PA.ta.days([{ t: 100 }, { t: 105 }, { t: 1440 + 100 }, { t: 1440 + 105 }, { t: 2880 + 5 }]);
  ok(days.length === 3 && days[1].s === 2 && days[1].e === 4, '交易日切分');
  const agg = PA.ta.aggregate([B(1, 2, 0.5, 1.5), B(1.5, 3, 1.4, 2.8), B(2.8, 2.9, 2, 2.1), B(2.1, 2.2, 1, 1.2)], 2);
  ok(agg.length === 2 && agg[0].h === 3 && agg[0].c === 2.8 && agg[1].l === 1, '周期合成');
}

/* ---------- 合成行情 ---------- */
section('合成行情');
{
  const a = PA.gen.series({ n: 300, seed: 42 }), b = PA.gen.series({ n: 300, seed: 42 }), c = PA.gen.series({ n: 300, seed: 43 });
  ok(JSON.stringify(a.bars) === JSON.stringify(b.bars), '同一个种子结果相同');
  ok(JSON.stringify(a.bars) !== JSON.stringify(c.bars), '不同种子结果不同');
  ok(a.bars.length === 300 && a.regime.length === 300, '长度正确');
  ok(a.bars.every(x => x.h >= Math.max(x.o, x.c) && x.l <= Math.min(x.o, x.c) && x.h > x.l), 'K线合法');
  const su = PA.gen.series({ seed: 5, plan: [['range', 30], ['spikeUp', 6]] });
  const sp = su.bars.slice(-6);
  ok(sp.filter(x => x.c > x.o).length >= 5, '多头急速: 几乎全是阳线');
  ok(sp[5].c - sp[0].o > 8, '多头急速: 涨幅明显', String(sp[5].c - sp[0].o));
  let okc = 0;
  for (let s = 1; s <= 40; s++) {
    const cu = PA.gen.series({ seed: s, plan: [['chanUp', 28]] }), cd = PA.gen.series({ seed: s, plan: [['chanDown', 28]] });
    if (cu.bars[27].c > cu.bars[0].o && cd.bars[27].c < cd.bars[0].o) okc++;
  }
  ok(okc >= 36, '通道方向正确 (40 次里至少 36 次)', String(okc));
  let rr = 0;
  for (let s = 1; s <= 40; s++) {
    const r = PA.gen.series({ seed: s, plan: [['range', 36]] }).bars;
    const hi = Math.max(...r.map(x => x.h)), lo = Math.min(...r.map(x => x.l));
    if (Math.abs(r[35].c - r[0].o) < (hi - lo) * 0.75 && hi - lo < 40) rr++;
  }
  ok(rr >= 34, '区间没有走成趋势 (40 次里至少 34 次)', String(rr));
  const cc = PA.gen.cycleCase(7);
  ok(cc.regime[cc.regime.length - 1] === cc.answer, '周期题: 最后一段就是答案');
}

/* ---------- 示意图脚本 ---------- */
section('示意图脚本');
{
  const f = PA.fig.build({ s: '+1*3 | +2 -1:0.5:0.2@a ^0.5+1 0:1:1@d', m: [['lab', 'a', 'below', 'X'], ['line', 'a.l', 'd.h', 'dash'], ['hl', 'a.h', 'a', 'end', 't'], ['buy', 'a+1', 'go'], ['zone', 0, 'end', 'z']] });
  ok(f.bars.length === 4, '隐藏的预热K线不显示', String(f.bars.length));
  eq(f.bars[0].o, 103, '承接上一根收盘'); eq(f.bars[0].c, 105, '实体');
  eq(f.bars[1].h, 105.5, '上影线'); eq(f.bars[1].l, 103.8, '下影线');
  eq(f.bars[2].o, 104.5, '跳空');
  eq(f.bars[3].h - f.bars[3].l, 2, '十字星');
  ok(f.marks[0].i === 1 && f.marks[3].i === 2 && f.marks[4].i2 === 3, '标注引用');
  eq(f.marks[1].p1, 103.8, '连线的点');
  let threw = false;
  try { PA.fig.build({ s: '+1 abc' }); } catch { threw = true; }
  ok(threw, '写错会报错');
}

/* ---------- 撮合引擎 ---------- */
section('撮合引擎');
{
  const mk = rows => rows.map((r, i) => ({ t: i * 5, o: r[0], h: r[1], l: r[2], c: r[3] }));
  // 突破买入 → 止盈
  let bars = mk([[100, 101, 99, 100.5], [100.5, 103, 100.4, 102.8], [102.8, 106, 102.5, 105.5], [105.5, 106, 105, 105.2]]);
  let E = PA.sim.create({ bars, start: 1, tick: 0.25, equity: 100000, riskPct: 1 });
  ok(!E.place({ side: 'long', type: 'stop', price: 100.25, stop: 98.75 }).ok, '突破买入价不能低于现价');
  ok(!E.place({ side: 'long', type: 'stop', price: 101.25 }).ok, '没有止损不让下单');
  ok(!E.place({ side: 'long', type: 'stop', price: 101.25, stop: 102 }).ok, '止损方向不对不让下单');
  ok(E.place({ side: 'long', type: 'stop', price: 101.25, stop: 98.75, target: 106.25 }).ok, '下突破买入单');
  let ev = E.step();
  ok(ev[0] && ev[0].type === 'fill' && ev[0].price === 101.25, '下一根突破成交', JSON.stringify(ev));
  eq(E.st.pos.qty, 1000 / 2.5, '仓位 = 风险金额 / 止损距离');
  ev = E.step();
  ok(E.st.pos, '目标没到, 仍然持仓');
  ok(Math.abs(E.openR() - (105.5 - 101.25) / 2.5) < 1e-9, '浮动盈亏');
  E.modify({ target: 105.75 });
  ev = E.step();
  ok(ev[0].type === 'exit' && ev[0].trade.reason === 'target', '止盈出场', JSON.stringify(ev));
  eq(ev[0].trade.r, 4.5 / 2.5, '盈利 R');
  eq(E.st.equity, 100000 + 1000 * 1.8, '账户权益');

  // 入场当根就被止损 (阴线: 开→高→低→收)
  bars = mk([[100, 101, 99, 100.5], [100.5, 101.5, 98, 98.2], [98.2, 99, 97, 98]]);
  E = PA.sim.create({ bars, start: 1, tick: 0.25 });
  E.place({ side: 'long', type: 'stop', price: 101.25, stop: 98.75, target: 103.75 });
  ev = E.step();
  ok(ev.length === 2 && ev[1].trade.reason === 'stop' && Math.abs(ev[1].trade.r + 1) < 1e-9, '阴线: 先突破成交, 再打到止损 = -1R', JSON.stringify(ev));

  // 阳线: 开→低→高→收, 低点在入场之前, 不应止损
  bars = mk([[100, 101, 99, 100.5], [100.5, 102, 98.5, 101.8], [101.8, 102, 101, 101.5]]);
  E = PA.sim.create({ bars, start: 1, tick: 0.25 });
  E.place({ side: 'long', type: 'stop', price: 101.25, stop: 98.75 });
  ev = E.step();
  ok(ev.length === 1 && ev[0].type === 'fill' && E.st.pos, '阳线: 低点发生在入场前, 不算止损', JSON.stringify(ev));

  // 跳空: 止损单按开盘价成交 (吃亏)
  bars = mk([[100, 101, 99, 100.5], [103, 104, 102.5, 103.5], [103.5, 104, 103, 103.2]]);
  E = PA.sim.create({ bars, start: 1, tick: 0.25 });
  E.place({ side: 'long', type: 'stop', price: 101.25, stop: 98.75 });
  ev = E.step();
  ok(ev[0].type === 'fill' && ev[0].price === 103, '跳空高开: 突破单按开盘价成交', JSON.stringify(ev));
  // 持仓后跳空低开越过止损: 亏损超过 1R
  bars = mk([[100, 101, 99, 100.5], [100.5, 102, 100.4, 101.8], [97, 97.5, 96, 96.5]]);
  E = PA.sim.create({ bars, start: 1, tick: 0.25 });
  E.place({ side: 'long', type: 'stop', price: 101.25, stop: 98.75 });
  E.step(); ev = E.step();
  ok(ev[0].type === 'exit' && ev[0].trade.exit === 97 && ev[0].trade.r < -1.6, '跳空越过止损: 按开盘价出场, 亏损大于 1R', JSON.stringify(ev));

  // 做空 + 限价单
  bars = mk([[100, 101, 99, 100], [100, 101.5, 99.8, 100.2], [100.2, 100.4, 97, 97.2], [97.2, 97.5, 95, 95.2]]);
  E = PA.sim.create({ bars, start: 1, tick: 0.25 });
  ok(!E.place({ side: 'short', type: 'limit', price: 99, stop: 102 }).ok, '限价卖出价不能低于现价');
  ok(E.place({ side: 'short', type: 'limit', price: 101.25, stop: 102.25, target: 96.25 }).ok, '下限价卖出单');
  ev = E.step();
  ok(ev[0].type === 'fill' && ev[0].price === 101.25 && E.st.pos.side === 'short', '限价卖出成交');
  E.step(); ev = E.step();
  ok(ev[0].type === 'exit' && ev[0].trade.reason === 'target' && Math.abs(ev[0].trade.r - 5) < 1e-9, '做空止盈 = +5R', JSON.stringify(ev));

  // 一根有效的挂单过期; 市价单; 手动平仓; 到头自动平仓
  bars = mk([[100, 101, 99, 100], [100, 100.5, 99.5, 100.2], [100.2, 101, 100, 100.8], [100.8, 102, 100.6, 101.9]]);
  E = PA.sim.create({ bars, start: 1, tick: 0.25 });
  E.place({ side: 'long', type: 'stop', price: 101.25, stop: 98.75, oneBar: true });
  ev = E.step();
  ok(ev[0].type === 'expired' && !E.st.pend, '只管一根的挂单: 没成交就撤');
  ok(E.place({ side: 'short', type: 'market', stop: 101.2 }).ok && E.st.pos.entry === 100.2, '市价单按现价成交');
  ok(!E.place({ side: 'long', type: 'market', stop: 99 }).ok, '已有持仓时不能再开');
  ok(!E.modify({ stop: 100 }).ok, '止损不能改到现价的另一侧');
  ev = E.step();
  ev = E.close();
  ok(ev[0].trade.reason === 'manual' && ev[0].trade.r < 0, '手动平仓');
  E.place({ side: 'long', type: 'market', stop: 99.8 });
  ev = E.step();
  ok(E.st.done && ev.some(x => x.type === 'end') && E.st.trades[1].reason === 'end', '走到最后自动平仓并结束');
  ok(E.step().length === 0, '结束后不再推进');

  // 存档 / 读档
  bars = mk([[100, 101, 99, 100.5], [100.5, 103, 100.4, 102.8], [102.8, 106, 102.5, 105.5], [105.5, 106, 105, 105.2]]);
  E = PA.sim.create({ bars, start: 1, tick: 0.25 });
  E.place({ side: 'long', type: 'stop', price: 101.25, stop: 98.75 });
  E.step();
  const snap = E.snapshot();
  const E2 = PA.sim.create({ bars, start: 1, tick: 0.25 });
  E2.restore(snap);
  ok(E2.st.n === 2 && E2.st.pos && E2.st.pos.entry === 101.25, '读档后状态一致');

  const s = PA.sim.stats([{ r: 2 }, { r: -1 }, { r: -1 }, { r: 1 }]);
  ok(s.n === 4 && s.wins === 2 && Math.abs(s.winRate - 0.5) < 1e-9 && Math.abs(s.avgR - 0.25) < 1e-9 && Math.abs(s.maxDD - 2) < 1e-9 && s.worstStreak === 2 && Math.abs(s.pf - 1.5) < 1e-9, '统计', JSON.stringify(s));
  const g = PA.sim.groupStats([{ r: 1, tag: 'H2' }, { r: -1, tag: '' }, { r: 2, tag: 'H2' }], 'tag');
  ok(g.length === 2 && g[0].key === 'H2' && g[0].stats.n === 2, '分组统计');

  // 标准答案: 强势上涨里做多应赚、做空应亏
  const upb = [];
  let p = 100;
  for (let i = 0; i < 30; i++) { upb.push({ t: i, o: p, h: p + 1.1, l: p - 0.1, c: p + 1 }); p += 1; }
  const rl = PA.sim.evalSetup(upb, 10, 'long', 0.25, 2, 20), rs = PA.sim.evalSetup(upb, 10, 'short', 0.25, 2, 20);
  ok(rl.filled && Math.abs(rl.r - 2) < 1e-9, '上涨中做多 +2R', JSON.stringify(rl));
  ok(!rs.filled && rs.r === 0, '上涨中卖出突破单不会成交', JSON.stringify(rs));
}

/* ---------- CSV 导入 ---------- */
section('CSV 导入');
{
  let csv = 'time,open,high,low,close,Volume\n';
  for (let i = 0; i < 60; i++) csv += `${1700000000 + i * 300},${100 + i},${101.25 + i},${99.5 + i},${100.75 + i},5\n`;
  const a = PA.market.parseCSV(csv, 'tv');
  ok(a.bars.length === 60 && a.meta.tf === 5 && a.meta.digits === 2, 'TradingView 格式', JSON.stringify(a.meta));
  let c2 = '日期,开盘,最高,最低,收盘,成交量\n';
  for (let i = 0; i < 40; i++) c2 += `2024/${String(1 + Math.floor(i / 28)).padStart(2, '0')}/${String(1 + (i % 28)).padStart(2, '0')},10.1,10.5,9.9,10.3,100\n`;
  const b = PA.market.parseCSV(c2, 'tdx');
  ok(b.bars.length === 40 && b.meta.tf === 1440 && b.meta.digits === 1, '中文表头日线', JSON.stringify(b.meta));
  let threw = false;
  try { PA.market.parseCSV('a,b\n1,2\n', 'x'); } catch { threw = true; }
  ok(threw, '坏文件给出错误');
}

/* ---------- 课程内容 ---------- */
if (fs.existsSync(path.join(ROOT, 'js/course'))) {
  const files = fs.readdirSync(path.join(ROOT, 'js/course')).filter(f => f.endsWith('.js')).sort();
  if (files.length) {
    section('课程内容');
    files.forEach(f => load('js/course/' + f));
    const C = PA.course;
    const ids = new Set();
    let units = 0, figs = 0, quiz = 0, terms = 0;
    for (const st of C.stages) {
      ok(st.id && st.title && st.units.length, '阶段 ' + st.id + ' 完整');
      for (const u of st.units) {
        units++;
        ok(!ids.has(u.id), '单元 id 不重复: ' + u.id);
        ids.add(u.id);
        ok(u.t && u.d && Array.isArray(u.cards) && u.cards.length >= 2, u.id + ' 有标题、简介和正文');
        ok(Array.isArray(u.keys) && u.keys.length >= 2, u.id + ' 有要点小结');
        ok(Array.isArray(u.quiz) && u.quiz.length >= 3, u.id + ' 至少 3 道测验', String(u.quiz && u.quiz.length));
        for (const c of u.cards) {
          ok(c.h && c.p, u.id + ' 卡片有标题和正文');
          if (c.fig) { figs++; try { const b = PA.fig.build(c.fig); ok(b.bars.length >= 3, u.id + ' 示意图有K线'); for (const m of b.marks) for (const k of ['i', 'i1', 'i2']) if (m[k] != null) ok(m[k] >= 0 && m[k] < b.bars.length, u.id + ' 标注没有画到图外', `${c.h}: ${JSON.stringify(m)}`); } catch (e) { ok(false, u.id + ' 示意图「' + c.h + '」', e.message); } }
        }
        for (const q of u.quiz) {
          quiz++;
          ok(q.q && Array.isArray(q.o) && q.o.length >= 2 && q.o.length <= 4, u.id + ' 题目有 2~4 个选项', q.q);
          ok(Number.isInteger(q.a) && q.a >= 0 && q.a < q.o.length, u.id + ' 答案序号有效', q.q);
          ok(q.w && q.w.length > 5, u.id + ' 有解析', q.q);
          ok(new Set(q.o).size === q.o.length, u.id + ' 选项不重复', q.q);
          if (q.fig) { try { PA.fig.build(q.fig); } catch (e) { ok(false, u.id + ' 题目配图', e.message); } }
        }
        for (const t of (u.terms || [])) { terms++; ok(t.length === 3 && t[0] && t[1] && t[2], u.id + ' 术语三项齐全', JSON.stringify(t)); }
      }
    }
    // (选项在页面上会随机打乱, 所以这里不检查正确答案的位置分布)
    console.log(`    ${C.stages.length} 个阶段, ${units} 个单元, ${figs} 张示意图, ${quiz} 道题, ${terms} 个术语`);
  }
}

console.log(`\n${fail ? '✗' : '✓'} 通过 ${pass} 项` + (fail ? `, 失败 ${fail} 项` : ''));
process.exit(fail ? 1 : 0);
