/* K线道场 — 端到端测试: 用本机 Chrome 把主要流程走一遍。
 *   先启动服务: node tools/serve.mjs      再运行: cd tools/e2e && node run.mjs [mobile] [dark]
 * 每一步截图存到 tools/e2e/shots/ 。 */
import { launch, BASE, shot, sleep, tap, go, MOBILE } from './lib.mjs';

const args = process.argv.slice(2);
const mobile = args.includes('mobile'), dark = args.includes('dark');
const tagName = (mobile ? 'm' : 'd') + (dark ? '-dark' : '');
const { browser, page, errors } = await launch(mobile ? MOBILE : { width: 1360, height: 880, deviceScaleFactor: 1 }, { dark });
let failed = 0, passed = 0;
function ok(cond, msg) { if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); } }
const S = name => shot(page, tagName + '-' + name);
const text = sel => page.evaluate(s => { const e = document.querySelector(s); return e ? e.textContent : null; }, sel);
const count = sel => page.evaluate(s => document.querySelectorAll(s).length, sel);
const store = () => page.evaluate(() => JSON.parse(localStorage.getItem('kxdc.v1') || '{}'));

await page.goto(BASE + '/?nosw#/learn', { waitUntil: 'networkidle0' });
await page.evaluate(() => { localStorage.clear(); });
await page.reload({ waitUntil: 'networkidle0' });
await sleep(300);

/* ---- 学习 ---- */
console.log('学习');
ok(await count('.u-row') === 36, '目录应有 36 课, 实际 ' + await count('.u-row'));
await S('01-learn');
// 切到 ICT / SMC 课程线, 再切回来
ok(await count('.track') === 4, '四条课程线');
await tap(page, '.track[data-track="smc"]');
await sleep(300);
ok(await count('.u-row') === 15, 'ICT / SMC 应有 15 课, 实际 ' + await count('.u-row'));
ok((await text('.track.on b')) === 'ICT / SMC', '当前课程线高亮');
await S('01-learn-smc');
await tap(page, '#continue');
await sleep(300);
ok((await text('.lesson-kicker')).startsWith('ICT / SMC · 第一阶段'), '从 ICT / SMC 的第一课开始: ' + await text('.lesson-kicker'));
await go(page, 'unit/model');
await sleep(300);
ok(await count('.figure canvas') === 2, '入场模型一课有两张示意图');
await S('02-unit-smc');
// 威科夫: 10 课, 示意图带成交量; 交易体系: 6 课
await go(page, 'learn');
await tap(page, '.track[data-track="wy"]');
await sleep(300);
ok(await count('.u-row') === 10 && (await text('.track.on b')) === '威科夫', '威科夫应有 10 课, 实际 ' + await count('.u-row'));
await go(page, 'unit/accum');
await sleep(350);
ok((await text('.lesson-kicker')).startsWith('威科夫 · 第二阶段'), '威科夫课文的阶段名: ' + await text('.lesson-kicker'));
ok(await page.evaluate(() => { const hs = document.querySelectorAll('.figure .k-host'); return hs.length === 1 && hs[0].clientHeight > 300 && !/出错/.test(hs[0].textContent); }), '带成交量的示意图更高, 而且画出来了');
await S('02-unit-wy');
await go(page, 'learn');
await tap(page, '.track[data-track="sys"]');
await sleep(300);
ok(await count('.u-row') === 6, '交易体系应有 6 课, 实际 ' + await count('.u-row'));
await go(page, 'unit/schools');
await sleep(300);
ok(await count('.figure canvas') === 1 && !(await page.evaluate(() => /出错/.test(document.querySelector('.view').textContent))), '三派对照一课的示意图');
await go(page, 'learn');
await tap(page, '.track[data-track="pa"]');
await sleep(250);
ok(await count('.u-row') === 36, '切回价格行为');
await go(page, 'unit/pa-intro');
ok((await text('.lesson-title')) !== null, '课文标题');
await sleep(300);
ok(await count('.figure canvas') >= 1, '课文里应有示意图');
await S('02-unit');
await tap(page, '#to-quiz');
await sleep(300);
let guard = 0;
while (await count('.q-opt') && guard++ < 12) {
  // 第一题故意答错, 其余答对
  await tap(page, guard === 1 ? '.q-opt[data-ok="0"]' : '.q-opt[data-ok="1"]');
  await sleep(120);
  if (guard === 1) await S('03-quiz');
  await tap(page, '#q-next');
  await sleep(150);
}
ok(await count('.result') === 1, '测验结束应显示结果');
await S('04-quiz-result');
let st = await store();
ok(st.units['pa-intro'] && st.units['pa-intro'].stars >= 1, '测验星级已保存');
ok(Object.keys(st.srs).some(k => k.startsWith('q:pa-intro')), '错题进入复习');
ok(Object.keys(st.srs).some(k => k.startsWith('t:pa-intro')), '术语进入复习');

/* ---- 训练 ---- */
console.log('训练');
await go(page, 'drills');
ok(await count('.drill-card') === 5, '训练目录 5 张卡');
await S('05-drills');
for (const id of ['bars', 'cycle', 'decide']) {
  await go(page, 'drill/' + id, 900);
  await page.waitForSelector('.q-opt', { timeout: 8000 });
  await sleep(400);
  await S('06-drill-' + id);
  let g = 0;
  while (await count('.q-opt') && g++ < 12) {
    await tap(page, '.q-opt:not(:disabled)');
    await sleep(250);
    if (g === 1) await S('06-drill-' + id + '-answered');
    ok(await count('.verdict') === 1, id + ' 第 ' + g + ' 题应有讲解');
    await tap(page, '#q-next');
    await sleep(250);
  }
  ok(await count('.result') === 1, id + ' 训练应有结果页');
}
// 数K线: 点图上的K线, 再确认
await go(page, 'drill/count', 900);
await page.waitForSelector('#confirm', { timeout: 8000 });
await sleep(400);
for (let g = 0; g < 8; g++) {
  const box = await (await page.$('.drill-chart canvas')).boundingBox();
  await page.mouse.click(box.x + box.width * 0.62, box.y + box.height * 0.5);
  await sleep(150);
  ok(await page.evaluate(() => !document.querySelector('#confirm').disabled), '点K线后可以确认');
  if (g === 0) await S('07-count-picked');
  await page.keyboard.press('ArrowRight');
  await tap(page, '#confirm');
  await sleep(250);
  if (g === 0) await S('07-count-answered');
  ok(await count('.verdict') === 1, '数K线第 ' + (g + 1) + ' 题应有讲解');
  await tap(page, '#q-next');
  await sleep(300);
}
ok(await count('.result') === 1, '数K线应有结果页');
st = await store();
ok(['bars', 'cycle', 'decide', 'count'].every(k => st.drills[k] && st.drills[k].plays === 1), '四个训练都已记录');

/* ---- 模拟交易 ---- */
console.log('模拟');
await go(page, 'sim', 500);
ok(await count('.ds') >= 16, '品种列表, 实际 ' + await count('.ds'));
await S('08-sim-setup');
await tap(page, '#start');
await page.waitForSelector('.desk', { timeout: 8000 });
await sleep(500);
await S('09-desk');
const sim = fn => page.evaluate(fn);
ok(await sim(() => !!PA.simLive), '交易台已就绪');
for (let i = 0; i < 6; i++) await page.keyboard.press('Space');
await sleep(150);
// 突破买入: 挂单 → 图上出现三条线
await page.keyboard.press('b');
await sleep(200);
ok(await count('#cancel') === 1, '挂单后应显示撤单按钮');
await S('10-desk-pending');
// 一直走到成交或自动撤单; 多试几次直到有持仓
let tries = 0;
while (tries++ < 40) {
  await page.keyboard.press('Space');
  await sleep(40);
  const s = await sim(() => ({ pos: !!PA.simLive.engine.st.pos, pend: !!PA.simLive.engine.st.pend, done: PA.simLive.engine.st.done }));
  if (s.pos || s.done) break;
  if (!s.pend) await page.keyboard.press(tries % 2 ? 'b' : 's');
}
await sleep(200);
ok(await sim(() => !!PA.simLive.engine.st.pos), '应当已经有持仓');
await S('11-desk-position');
// 拖动止损线 (向不利方向拖一点点 = 放宽; 引擎应当拒绝或接受, 但不能报错)
const info = await sim(() => { const g = PA.simLive.chart.geo(), p = PA.simLive.engine.st.pos; return { y: g.Y(p.stop), w: g.plotW, side: p.side, stop: p.stop }; });
const cbox = await (await page.$('.desk-chart canvas')).boundingBox();
await page.mouse.move(cbox.x + info.w * 0.5, cbox.y + info.y);
await page.mouse.down();
await page.mouse.move(cbox.x + info.w * 0.5, cbox.y + info.y + (info.side === 'long' ? -6 : 6), { steps: 4 });
await page.mouse.up();
await sleep(200);
const stop2 = await sim(() => PA.simLive.engine.st.pos && PA.simLive.engine.st.pos.stop);
ok(stop2 !== null && stop2 !== info.stop, '拖动后止损应改变: ' + info.stop + ' → ' + stop2);
// 走到平仓为止, 再做一笔市价单并手动平掉
tries = 0;
while (tries++ < 60 && await sim(() => !!PA.simLive.engine.st.pos)) { await page.keyboard.press('Space'); await sleep(30); }
if (!(await sim(() => PA.simLive.engine.st.done))) {
  await tap(page, '.t-opts .chip:nth-child(1)');
  await tap(page, '#sell-mkt');
  await sleep(150);
  ok(await sim(() => !!PA.simLive.engine.st.pos), '市价单应立即成交');
  await page.keyboard.press('Space'); await page.keyboard.press('Space');
  await sleep(100);
  if (await sim(() => !!PA.simLive.engine.st.pos)) await page.keyboard.press('c');
  await sleep(150);
}
ok(await sim(() => PA.simLive.engine.st.trades.length >= 1), '应至少完成一笔交易');
await S('12-desk-trades');
// 刷新页面: 进度应当恢复
const before = await sim(() => ({ n: PA.simLive.engine.st.n, t: PA.simLive.engine.st.trades.length }));
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.desk', { timeout: 8000 });
await sleep(400);
const after = await sim(() => ({ n: PA.simLive.engine.st.n, t: PA.simLive.engine.st.trades.length }));
ok(before.n === after.n && before.t === after.t, '刷新后进度应恢复: ' + JSON.stringify(before) + ' vs ' + JSON.stringify(after));
// 自动播放几根, 然后结束
await page.keyboard.press('p');
await sleep(1600);
await page.keyboard.press('p');
ok(await sim(() => PA.simLive.engine.st.n) > after.n, '自动播放应推进K线');
await tap(page, '#finish');
await sleep(200);
await tap(page, '.modal .btn.pri');
await page.waitForSelector('.review-chart canvas', { timeout: 8000 });
await sleep(700);
ok(await count('.tile') === 4, '复盘页应有 4 个指标');
ok(await count('.insight') >= 1, '复盘页应有点评');
await S('13-review');
st = await store();
ok(st.sim.sessions.length === 1 && st.sim.cur === null, '对局已存档');

// 再用合成行情和日线各开一局, 快速走完
for (const ds of ['syn', 'spx-d', 'btc60']) {
  await go(page, 'sim', 400);
  await tap(page, '.ds[data-ds="' + ds + '"]');
  await tap(page, '.seg button:first-child');
  await tap(page, '#start');
  await page.waitForSelector('.desk', { timeout: 8000 });
  await sleep(300);
  if (ds === 'spx-d') await S('14-desk-daily');
  const r = await sim(() => {
    const E = PA.simLive.engine; let k = 0;
    while (!E.st.done && k++ < 400) {
      if (!E.st.pos && !E.st.pend && k % 7 === 0) PA.simLive.order(k % 2 ? 'long' : 'short', k % 3 ? 'stop' : 'limit');
      PA.simLive.step();
    }
    return { done: E.st.done, n: E.st.trades.length };
  });
  ok(r.done, ds + ' 应能走完');
  await page.waitForSelector('.review-chart canvas', { timeout: 8000 });
  await sleep(500);
  if (ds === 'syn') await S('15-review-syn');
}

/* ---- 仓位 ---- */
console.log('仓位');
const setv = (sel, v) => page.evaluate((s, x) => { const e = document.querySelector(s); e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); }, sel, String(v));
await go(page, 'pos', 400);
ok(await count('#pos-markets .chip') === 6, '六类市场');
ok((await text('#pos-side')) === '做多' && (await text('#pos-qty')).startsWith('0.022'), '默认示例: BTC 做多 0.022, 实际 ' + await text('#pos-qty'));
ok(await count('#k-chart svg path') === 1 && await count('#k-compare tr') === 5 && await count('#k-streak tr') === 7, '凯利曲线和两张表');
await S('15-pos');
// 自己填: 1000 U, 2%, 100000 入场, 99500 止损, 不设目标 → 20 / (500 + 99.75) = 0.033
await setv('#pos-cap', 1000); await setv('#pos-risk', 2); await setv('#pos-entry', 100000); await setv('#pos-stop', 99500); await setv('#pos-target', '');
await sleep(150);
ok((await text('#pos-qty')).startsWith('0.033'), '改价格后重新计算: ' + await text('#pos-qty'));
ok((await text('#pos-profit')) === '—', '不填目标价也能算');
// 止损放到上方 = 做空
await setv('#pos-stop', 100500);
await sleep(100);
ok((await text('#pos-side')) === '做空', '止损在上方判为做空');
// 杠杆拉满 + 止损放远: 应提示先强平
await setv('#pos-stop', 98000); await tap(page, '#pos-levs .chip[data-lev="125"]');
await sleep(150);
ok(await count('.alert[data-warn="liq"]') === 1, '强平价在止损之前要提醒');
await tap(page, '#pos-levs .chip[data-lev="10"]');
// 换市场: 中国期货 → 螺纹钢, 10 万元 1%
await tap(page, '#pos-markets .chip[data-market="cn"]');
await sleep(200);
ok((await text('#pos-qty')).trim().endsWith('手'), '期货以手为单位: ' + await text('#pos-qty'));
ok(await page.evaluate(() => document.querySelector('label[for="pos-lev"]').textContent.includes('保证金比例')), '期货用保证金比例');
ok((await text('#pos-qty')).startsWith('9'), '螺纹钢 10 万元 2% 风险开 9 手: ' + await text('#pos-qty'));
await page.select('#pos-inst', 'if2');
await sleep(200);
ok((await text('#pos-qty')).startsWith('0') && await count('.alert[data-warn="nomargin"]') === 1, '10 万元开不了一手沪深300, 提示保证金不够');
await S('15-pos-cn');
await tap(page, '#pos-markets .chip[data-market="index"]');
await sleep(200);
ok(await count('.alert[data-warn="small"]') === 1, '1 万美元做 ES: 一手都开不了要提醒');
await tap(page, '#pos-markets .chip[data-market="fx"]');
await sleep(150);
ok((await text('#pos-qty')).startsWith('0.64'), '外汇示例 2% 风险 0.64 手: ' + await text('#pos-qty'));
// 凯利: 负期望; 再用模拟成绩; 套用四分之一凯利
await setv('#k-p', 30); await setv('#k-b', 1);
await sleep(150);
ok((await text('#k-full')) === '不下注' && await count('#k-compare') === 0, '负期望不给仓位');
await tap(page, '#k-from-sim');
await sleep(200);
await setv('#k-p', 50); await setv('#k-b', 2);
await sleep(200);
ok((await text('#k-full')) === '25%', '胜率 50% 盈亏比 2 → 全凯利 25%, 实际 ' + await text('#k-full'));
await tap(page, '#k-compare [data-apply="¼ 凯利"]');
await sleep(250);
ok(await page.evaluate(() => document.querySelector('#pos-risk').value) === '6.25', '套用 ¼ 凯利 → 每笔 6.25%');
ok(await count('.alert[data-warn="risk"]') === 1, '风险超过 5% 要提醒');
st = await store();
ok(st.settings.pos && st.settings.pos.market === 'fx' && st.settings.pos.riskPct === 6.25, '仓位页的输入已保存');
await page.reload({ waitUntil: 'networkidle0' });
await sleep(300);
ok(await page.evaluate(() => document.querySelector('#pos-risk').value) === '6.25' && await page.evaluate(() => document.querySelector('#pos-markets .chip.on').textContent) === '外汇', '刷新后恢复上次的输入');
// 曲线悬停
await page.evaluate(() => document.querySelector('#k-chart').scrollIntoView({ block: 'center' }));
await sleep(200);
const kc = await (await page.$('#k-chart')).boundingBox();
await page.mouse.move(kc.x + kc.width * 0.4, kc.y + kc.height * 0.5);
await sleep(150);
ok(await page.evaluate(() => { const t = document.querySelector('#k-chart .curve-tip'); return t && t.style.display !== 'none' && /倍凯利/.test(t.textContent); }), '凯利曲线悬停提示');
await S('15-pos-kelly');
await page.mouse.move(2, 2);

/* ---- 交易日志 ---- */
console.log('交易日志');
const hash = () => page.evaluate(() => location.hash);
const valOf = sel => page.evaluate(s => document.querySelector(s).value, sel);
// 从仓位页把算好的一单带过来
const posEntry = await valOf('#pos-entry'), posStop = await valOf('#pos-stop');
await tap(page, '#pos-log');
await sleep(350);
ok((await hash()) === '#/journal/new' && await count('#j-form') === 1, '从仓位页进入记一笔');
ok((await valOf('#j-name')).length > 2 && (await valOf('#j-entry')) === posEntry && (await valOf('#j-stop')) === posStop && parseFloat(await valOf('#j-qty')) > 0, '品种、价格和数量已带过来: ' + await valOf('#j-name') + ' ' + await valOf('#j-entry') + ' ' + await valOf('#j-qty'));
ok(/做多|做空/.test(await text('#j-side')), '方向自动判断: ' + await text('#j-side'));
ok(await page.evaluate(() => document.querySelector('.nav-b.on').getAttribute('data-nav')) === 'pos', '日志页归在「仓位」下');
await tap(page, '#j-tags .chip[data-tag="突破回调"]');
await setv('#j-note', '回踩不破前高，顺势');
await S('16-journal-new');
await tap(page, '#j-save');
await sleep(250);
ok(await count('#j-open .j-card') === 1 && await count('#j-form') === 0, '保存后出现在持仓中');
// 手动记一笔做空: 100 入场, 102 止损, 96 目标
await tap(page, '#j-new');
await sleep(150);
await setv('#j-entry', 100); await setv('#j-stop', 98); await setv('#j-target', 97);
await tap(page, '#j-save');
await sleep(150);
ok(await count('#j-form') === 1 && await count('#j-open .j-card') === 1, '没填品种不能保存');
await setv('#j-name', '测试品种');
await tap(page, '#j-save');
await sleep(150);
ok(await count('#j-form') === 1 && await count('#j-open .j-card') === 1, '目标价在错误的一边不能保存');
await setv('#j-stop', 102); await setv('#j-target', 96);
await sleep(100);
ok(/做空/.test(await text('#j-side')) && /盈亏比 2/.test(await text('#j-side')), '做空, 盈亏比 2: ' + await text('#j-side'));
await tap(page, '#j-tags .chip[data-tag="失败突破"]');
await tap(page, '#j-save');
await sleep(250);
ok(await count('#j-open .j-card') === 2, '两笔持仓');
st = await store();
ok(st.journal.length === 2 && st.journal[1].side === 'short' && st.journal[1].status === 'open' && st.journal[0].tag === '突破回调' && st.journal[0].qty > 0, '日志已写入存档');
// 平仓: 做空那笔到达目标 = +2R, 按计划
await tap(page, '#j-open .j-card:first-child [data-close]');
await sleep(150);
await tap(page, '#j-hit-target');
await sleep(100);
ok((await text('#j-exit-r')) === '结果 +2.00R', '出场价填目标 → +2R: ' + await text('#j-exit-r'));
await S('16-journal-close');
await tap(page, '#j-close-ok');
await sleep(250);
ok(await count('#j-open .j-card') === 1 && await count('#j-closed tr') === 2, '平仓后移到已平仓');
ok((await text('#j-stats .tile .v')) === '+2.00R' && /样本只有 1 笔/.test(await text('#j-sample')) && /还谈不上统计/.test(await text('#j-sample')), '统计与样本量提示: ' + await text('#j-sample'));
// 另一笔打到止损, 计划外
await tap(page, '#j-open .j-card:first-child [data-close]');
await sleep(150);
await tap(page, '#j-hit-stop');
await tap(page, '#j-plan button:nth-child(2)');
await setv('#j-review', '追进去的，没等回踩');
await tap(page, '#j-close-ok');
await sleep(250);
ok(await count('#j-empty') === 1 && await count('#j-closed tr') === 3, '全部平仓');
ok((await text('#j-stats .tile .v')) === '+1.00R' && await count('#j-by-plan tr') === 3 && await count('#j-by-tag tr') === 3, '合计 +1R, 按执行和形态各分两组');
ok(await page.evaluate(() => Array.from(document.querySelectorAll('#j-by-plan tr')).some(r => /计划外/.test(r.textContent) && /-1\.00R/.test(r.textContent))), '计划外的一组是 -1R');
st = await store();
ok(st.journal.every(t => t.status === 'closed') && st.journal[0].r === -1 && st.journal[0].plan === false && st.journal[1].r === 2 && st.journal[1].plan === true, '平仓结果已保存: ' + JSON.stringify(st.journal.map(t => [t.r, t.plan])));
await S('16-journal');
await page.reload({ waitUntil: 'networkidle0' });
await sleep(300);
ok(await count('#j-closed tr') === 3, '刷新后日志还在');
await go(page, 'pos', 300);
ok(/交易日志（2）/.test(await text('#pos-journal')), '仓位页显示日志笔数: ' + await text('#pos-journal'));
await go(page, 'me', 300);
ok(/合计 \+1\.00R/.test(await text('#me-journal')), '「我的」页有日志小结: ' + await text('#me-journal'));
// 删除一条
await go(page, 'journal', 300);
await tap(page, '#j-closed tr:nth-child(2) .iconbtn');
await sleep(150);
await tap(page, '.modal .btn.pri');
await sleep(250);
ok(await count('#j-closed tr') === 2 && (await store()).journal.length === 1, '删除一条记录');

/* ---- 复习 ---- */
console.log('复习');
await go(page, 'review');
ok(+(await text('#due-n')) >= 1, '应有到期的错题');
await S('16-review-home');
await tap(page, '#go');
await sleep(200);
await S('17-review-card');
guard = 0;
while (!(await count('.result')) && guard++ < 50) {
  if (await count('.flash')) { await tap(page, '.flash'); await sleep(60); if (guard === 1) await S('17-review-flipped'); await tap(page, '.grade .btn.pri'); }
  else { await tap(page, '.q-opt[data-ok="1"]'); await sleep(60); await tap(page, '#q-next'); }
  await sleep(80);
}
ok(await count('.result') === 1, '复习应能完成');
await go(page, 'review/terms');
ok(await count('.gloss-item') > 100, '术语表, 实际 ' + await count('.gloss-item'));
await page.type('#term-q', 'wedge');
await sleep(150);
ok(await count('.gloss-item') >= 1 && await count('.gloss-item') < 20, '术语搜索');
await S('18-terms');

/* ---- 我的 ---- */
console.log('我的');
await go(page, 'me', 600);
ok(await count('#curve svg path') === 1, '应画出累计 R 曲线');
ok(await count('.set-row') >= 12, '设置项');
const cv = await (await page.$('#curve')).boundingBox();
await page.evaluate(() => document.querySelector('#curve').scrollIntoView({ block: 'center' }));
await sleep(200);
const cv2 = await (await page.$('#curve')).boundingBox();
await page.mouse.move(cv2.x + cv2.width * 0.5, cv2.y + cv2.height * 0.5);
await sleep(150);
ok(await page.evaluate(() => { const t = document.querySelector('.curve-tip'); return t && t.style.display !== 'none'; }), '曲线悬停提示');
await S('19-me-curve');
await page.mouse.move(2, 2);
await page.evaluate(() => window.scrollTo(0, 0));
await shot(page, tagName + '-20-me-full', true);
// 切换主题和K线颜色
await page.evaluate(() => { PA.store.set('theme', 'dark'); PA.store.set('upColor', 'red'); PA.ui.applyTheme(); });
ok(await page.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark' && document.documentElement.getAttribute('data-up') === 'red'), '主题切换');
await go(page, 'learn');
await S('21-learn-dark-red');
await page.evaluate(() => { PA.store.set('theme', 'auto'); PA.store.set('upColor', 'green'); PA.ui.applyTheme(); });
// 备份 → 清空 → 恢复
const backup = await page.evaluate(() => PA.store.exportJSON());
await page.evaluate(() => PA.store.reset());
ok((await store()).sim.sessions.length === 0, '清空');
await page.evaluate(b => PA.store.importJSON(b), backup);
ok((await store()).sim.sessions.length === 4, '恢复');

/* ---- 所有课文都能打开, 示意图不报错 ---- */
console.log('全部课文');
const ids = await page.evaluate(() => PA.course.all().map(u => u.id));
for (const id of ids) {
  await go(page, 'unit/' + id, 220);
  const bad = await page.evaluate(() => Array.from(document.querySelectorAll('.k-host')).filter(e => /示意图出错/.test(e.textContent)).length);
  ok(bad === 0, id + ' 有示意图出错');
}

const real = errors.filter(e => !/favicon/.test(e));
ok(real.length === 0, '浏览器报错:\n    ' + real.join('\n    '));
console.log(failed ? `\n✗ ${failed} 项失败, ${passed} 项通过 (${tagName})` : `\n✓ 全部通过 ${passed} 项 (${tagName})`);
await browser.close();
process.exit(failed ? 1 : 0);
