/* K线道场 — 专项训练: 四种短平快的读图练习, 每轮 8~10 题 */
(function () {
  var PA = window.PA, h = PA.h, UI = PA.ui, S = PA.store, M = PA.market, TA = PA.ta;

  /* 训练用的真实行情 (标普 5 分钟)。读不到就退回合成行情。 */
  var dataP = null;
  function data() {
    if (!dataP) {
      dataP = M.load('es5').catch(function () { return M.load('syn', { seed: 20240607 }); }).then(function (d) {
        var bars = d.bars;
        return { meta: d.meta, bars: bars, ema: TA.ema(bars, 20), avg: TA.avgRange(bars, 20), counts: TA.counts(bars) };
      });
      dataP.catch(function () { dataP = null; });
    }
    return dataP;
  }
  function ri(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
  function sameDay(bars, a, b) { return Math.floor(bars[a].t / 1440) === Math.floor(bars[b].t / 1440); }
  function dayStart(bars, i) { var s = i; while (s > 0 && sameDay(bars, s - 1, i)) s--; return s; }
  function pct(x) { return Math.round(x * 100) + '%'; }

  /* 画一小段行情。full 模式才能点K线。 */
  function miniChart(host, bars, n, meta, clickable) {
    var w = host.clientWidth || 640;
    var c = PA.chart(host, {
      mode: 'full', digits: meta.digits, tick: meta.tick, tf: meta.tf, hideDate: true, showEma: true, showNums: false,
      barW: PA.clamp(Math.floor((w - 70) / (n + 5)), 4, 16), interactive: clickable !== false
    });
    c.setData(bars, n);
    return c;
  }

  /* ================= 四个训练 ================= */
  var DRILLS = [
    {
      id: 'bars', icon: 'candles', title: 'K线识别', total: 10, real: true,
      desc: '看一眼就要知道：这根K线是谁在控制？它和前一根是什么关系？',
      ask: function (q, D) {
        var bars = D.bars, type = Math.random() < 0.55 ? 'kind' : 'rel', want, i, b, p, ok = false;
        for (var t = 0; t < 4000 && !ok; t++) {
          i = ri(40, bars.length - 8); b = TA.bar(bars, i, D.avg[i]); p = bars[i - 1];
          var cur = bars[i];
          if (b.range < 0.6 * D.avg[i] || !sameDay(bars, i, i + 5) || i - dayStart(bars, i) < 8) continue;
          if (type === 'kind') {
            want = PA.pick(['bull', 'bear', 'doji']);
            ok = (want === 'bull' && b.kind === 'bullStrong' && b.bodyPct >= 0.68) ||
                 (want === 'bear' && b.kind === 'bearStrong' && b.bodyPct >= 0.68) ||
                 (want === 'doji' && b.bodyPct <= 0.16);
          } else {
            want = PA.pick(['inside', 'outside', 'none']);
            ok = (want === 'inside' && cur.h < p.h && cur.l > p.l) ||
                 (want === 'outside' && cur.h > p.h && cur.l < p.l) ||
                 (want === 'none' && ((cur.h > p.h && cur.l > p.l) || (cur.h < p.h && cur.l < p.l)));
          }
        }
        var s = Math.max(i - ri(22, 28), dayStart(bars, i)), e = i + ri(2, 5);
        if (i - s < 6) s = i - 24;
        var win = bars.slice(s, e), li = i - s;
        var chart = q.chart(miniChart(q.host, win, win.length, D.meta, false));
        chart.setMarks([{ t: 'hi', i: li }]);
        var opts, ans, why;
        if (type === 'kind') {
          q.text('高亮的这根K线，是哪一种？');
          opts = ['多头趋势K线', '空头趋势K线', '十字星'];
          ans = want === 'bull' ? 0 : want === 'bear' ? 1 : 2;
          why = want === 'doji'
            ? '实体只占整根K线的 ' + pct(b.bodyPct) + '，开盘和收盘几乎在同一个位置。多空在这根K线里打了个平手——十字星本身就是一个一根K线的交易区间。'
            : '实体占整根K线的 ' + pct(b.bodyPct) + '，收盘在全长的 ' + pct(b.closePos) + ' 处，' + (want === 'bull' ? '几乎收在最高。这根K线从头到尾由多头控制。' : '几乎收在最低。这根K线从头到尾由空头控制。');
        } else {
          q.text('高亮的这根K线，和它前面那根是什么关系？');
          opts = ['内包线', '外包线', '都不是'];
          ans = want === 'inside' ? 0 : want === 'outside' ? 1 : 2;
          why = want === 'inside' ? '它的高点低于前一根的高点，低点高于前一根的低点，整根都缩在前一根的范围里——内包线，代表暂停和收敛，是一个突破模式。'
            : want === 'outside' ? '它的高点和低点都越过了前一根。两边的突破单都被触发过，最后收盘的位置说明谁赢了。外包线之后的方向往往不明朗，新手最好等下一根。'
            : '它只越过了前一根的一端：高点和低点是一起' + (win[li].h > win[li - 1].h ? '抬高' : '降低') + '的。既没有被前一根包住，也没有把前一根包住。';
        }
        q.options(opts, ans, function (ok2) { q.done(ok2, why); });
      }
    },
    {
      id: 'count', icon: 'hash', title: '数K线', total: 8, real: true,
      desc: '在回调里点出 H2 或 L2。这是 Brooks 最常用的顺势入场点，必须数得又快又准。',
      ask: function (q, D) {
        var bars = D.bars, up, arr, i, j, k, s, e, ok = false;
        for (var t = 0; t < 6000 && !ok; t++) {
          i = ri(70, bars.length - 8); up = Math.random() < 0.5; arr = up ? D.counts.H : D.counts.L;
          if (arr[i] !== 2) continue;
          if (up ? D.ema[i] <= D.ema[i - 12] : D.ema[i] >= D.ema[i - 12]) continue;
          for (j = i - 1; j > i - 14 && arr[j] !== 1; j--) { /* 找 H1 */ }
          if (arr[j] !== 1) continue;
          k = j - 1;
          for (var x = j - 1; x >= j - 12; x--) if (up ? bars[x].h > bars[k].h : bars[x].l < bars[k].l) k = x;
          if (i - k > 16 || j - k < 1) continue;
          s = k - ri(16, 22); e = i + ri(2, 4) + 1;
          if (!sameDay(bars, s, e - 1)) { s = dayStart(bars, k); if (k - s < 8 || !sameDay(bars, s, e - 1)) continue; }
          var dup = false;
          for (x = k + 1; x < e; x++) if (x !== i && arr[x] === 2) dup = true;
          ok = !dup;
        }
        var win = bars.slice(s, e), li = i - s, lj = j - s, lk = k - s;
        var chart = q.chart(miniChart(q.host, win, win.length, D.meta, true));
        var base = [{ t: 'lab', i: lk, pos: up ? 'above' : 'below', text: up ? '回调从这里开始' : '反弹从这里开始', color: 'accent' }];
        chart.setMarks(base);
        q.text(up ? '上涨途中的一次回调。点出 H2 那根K线，然后确认。' : '下跌途中的一次反弹。点出 L2 那根K线，然后确认。');
        var sel = -1, locked = false;
        var tip = h('span', { class: 'small muted grow', text: '在图上点一根K线（← → 可以微调）' });
        var okBtn = h('button', { class: 'btn pri', id: 'confirm', disabled: true, onclick: confirm }, '确认', h('kbd', { text: '回车' }));
        q.body.appendChild(h('div', { class: 'row mt12' }, tip, okBtn));
        function pick(idx) {
          if (locked) return;
          sel = PA.clamp(idx, 0, win.length - 1);
          chart.setMarks(base.concat([{ t: 'hi', i: sel }]));
          tip.textContent = '已选中第 ' + (sel + 1) + ' 根，可以继续调整';
          okBtn.disabled = false;
        }
        chart.on.barClick = function (idx) { pick(idx); };
        function confirm() {
          if (locked || sel < 0) return;
          locked = true; okBtn.disabled = true;
          var right = sel === li, zero = win.map(function () { return 0; });
          chart.setCounts(up ? { H: D.counts.H.slice(s, e), L: zero } : { H: zero, L: D.counts.L.slice(s, e) });
          chart.setMarks(base.concat([{ t: 'hi', i: li }, { t: up ? 'buy' : 'sell', i: li }]));
          var rule = up ? '回调中第一次有K线的高点超过前一根的高点是 H1；之后价格再回落，第二次出现高点超过前一根，就是 H2。' : '反弹中第一次有K线的低点跌破前一根的低点是 L1；之后价格再反弹，第二次出现低点跌破前一根，就是 L2。';
          var why = right ? rule
            : sel === lj ? '你点的是 ' + (up ? 'H1' : 'L1') + '。' + rule
            : (sel > lk && sel < lj ? '这根还在第一段' + (up ? '回落' : '反弹') + '里，' + (up ? '高点没有超过前一根' : '低点没有跌破前一根') + '。' : '') + rule;
          q.done(right, why);
        }
        q.keys(function (ev) {
          if (locked) return false;
          if (ev.key === 'ArrowLeft') { pick(sel < 0 ? win.length - 1 : sel - 1); return true; }
          if (ev.key === 'ArrowRight') { pick(sel < 0 ? win.length - 1 : sel + 1); return true; }
          if (ev.key === 'Enter') { confirm(); return true; }
          return false;
        });
      }
    },
    {
      id: 'cycle', icon: 'cycle', title: '周期判断', total: 8,
      desc: '突破、通道、还是交易区间？先认出市场处在哪个阶段，再谈怎么做。',
      ask: function (q) {
        var cs = PA.gen.cycleCase(ri(1, 1e6)), bars = cs.bars, n = bars.length;
        var c = PA.chart(q.host, { mode: 'fig', showEma: true, figBarW: 14 });
        c.setData(bars, n);
        q.chart(c);
        var from = n - 1;
        while (from > 0 && cs.regime[from - 1] === cs.regime[n - 1]) from--;
        q.text('只看最右边这一段：市场现在处在什么状态？');
        var keys = ['spikeUp', 'chanUp', 'range', 'chanDown', 'spikeDown'];
        var labels = ['向上的急速', '上升通道', '交易区间', '下降通道', '向下的急速'];
        var WHY = {
          spikeUp: '连续几根大阳线，实体大、彼此很少重叠、收盘贴近最高——这是向上的急速。此刻始终入场方向是多，任何卖出都只是在赌它马上结束。',
          spikeDown: '连续几根大阴线，实体大、彼此很少重叠、收盘贴近最低——这是向下的急速。此刻始终入场方向是空，不要去接。',
          chanUp: '高点和低点还在抬高，但K线重叠变多、回调变深、斜率变缓——这是上升通道。在回调里顺势买，同时记住：通道最终大多演变成交易区间。',
          chanDown: '高点和低点还在降低，但K线重叠变多、反弹变深、斜率变缓——这是下降通道。在反弹里顺势卖，同时记住：通道最终大多演变成交易区间。',
          range: '价格反复穿过均线，上去的会下来、下来的会上去，均线走平——这是交易区间。低买、高卖、小目标，中间不做；多数突破会失败。'
        };
        q.options(labels, keys.indexOf(cs.answer), function (ok) {
          c.setMarks([{ t: 'zone', i1: from, i2: n - 1, text: labels[keys.indexOf(cs.answer)], color: 'accent' }]);
          q.done(ok, WHY[cs.answer]);
        }, 'three');
      }
    },
    {
      id: 'decide', icon: 'bolt', title: '看图决策', total: 10, real: true,
      desc: '真实行情停在某一根K线上：突破买入、突破卖出，还是观望？答完立刻揭晓后面的走势。',
      ask: function (q, D) {
        var bars = D.bars, tick = D.meta.tick, i, s, win, li, L, Sh, ok = false;
        for (var t = 0; t < 400 && !ok; t++) {
          i = ri(80, bars.length - 40);
          var sig = D.counts.H[i] === 2 || D.counts.L[i] === 2 || D.counts.H[i] === 1 || D.counts.L[i] === 1 || /Strong/.test(TA.bar(bars, i, D.avg[i]).kind);
          if (!sig && Math.random() < 0.7) continue;
          if (bars[i].h - bars[i].l < 0.5 * D.avg[i]) continue;
          // 信号K线和它之后的 32 根要在同一个交易日里
          if (Math.floor(bars[i].t / 1440) !== Math.floor(bars[i + 32].t / 1440)) continue;
          ok = true;
        }
        s = i - 64; win = bars.slice(s, i + 34); li = i - s;
        L = PA.sim.evalSetup(win, li, 'long', tick, 2, 30);
        Sh = PA.sim.evalSetup(win, li, 'short', tick, 2, 30);
        var chart = q.chart(miniChart(q.host, win, li + 1, D.meta, true));
        chart.setMarks([{ t: 'hi', i: li }]);
        q.text('行情走到高亮的这根K线。下一根，你怎么做？（止损放在这根K线的另一端，目标 2R）');
        var ctx = TA.context(win, TA.ema(win, 20), TA.avgRange(win, 20), li);
        function say(res, side) {
          var nm = side === 'long' ? '突破买入' : '突破卖出';
          if (!res.filled) return nm + '：下一根没有触发，不成交';
          return nm + '：' + PA.fmtR(res.r) + '（' + ({ stop: '止损', target: '到达 2R 目标', end: '30 根后仍未分出胜负，按收盘价了结' }[res.reason] || res.reason) + '）';
        }
        q.options(['突破买入', '突破卖出', '观望'], -1, function (_, picked) {
          var res = picked === 0 ? L : picked === 1 ? Sh : null;
          var best = Math.max(L.filled ? L.r : 0, Sh.filled ? Sh.r : 0);
          var good, kind, head, r = 0;
          if (res) {
            r = res.filled ? res.r : 0;
            good = res.filled && res.r > 0;
            kind = !res.filled ? 'neutral' : good ? 'good' : 'bad';
            head = !res.filled ? '没有成交。' : good ? '这一笔赚了 ' + PA.fmtR(res.r) + '。' : '这一笔亏了 ' + PA.fmtR(res.r) + '。';
          } else {
            good = best <= 0.5;
            kind = good ? 'good' : 'neutral';
            head = good ? '观望是对的，两个方向都没有像样的利润。' : '这次错过了一个 ' + PA.fmtR(best) + ' 的机会。';
          }
          var show = res && res.filled ? res : (L.filled && L.r >= (Sh.filled ? Sh.r : -9) ? L : Sh.filled ? Sh : null);
          var side = show === L ? 'long' : 'short';
          chart.setN(Math.min(win.length, (show ? show.iExit : li + 12) + 6));
          chart.follow();
          if (show) {
            chart.setTrades([{ side: side, iEntry: show.iEntry, iExit: show.iExit, entry: show.entry, exit: show.exit, r: show.r }]);
            chart.setLines([{ id: 'e', price: show.entry, kind: 'entry', label: side === 'long' ? '买入' : '卖出' }, { id: 's', price: show.stop, kind: 'stop', label: '止损' }, { id: 't', price: show.target, kind: 'target', label: '2R' }]);
          }
          var bg = ctx === 'up' ? '当时均线向上、价格在均线上方，做多是顺势。' : ctx === 'down' ? '当时均线向下、价格在均线下方，做空是顺势。' : '当时均线走平，更像交易区间：突破单的胜率不高。';
          q.done(good, head + ' ' + bg + '<br><span class="small muted">' + say(L, 'long') + '；' + say(Sh, 'short') + '。</span>', kind, r);
        }, 'three');
      },
      sum: function (st) { return '10 题合计 ' + PA.fmtR(st.r) + '，判断正确 ' + st.right + ' 题'; }
    }
  ];

  /* ================= 目录页 ================= */
  UI.route('drills', function (args, view) {
    var page = h('div', { class: 'page' });
    page.appendChild(h('h1', { class: 'title', text: '专项训练' }));
    page.appendChild(h('p', { class: 'sub', text: '读图是手艺，靠的是重复。每轮几分钟，题目来自真实行情，每次都不一样。' }));
    var grid = h('div', { class: 'drill-grid' });
    DRILLS.forEach(function (d) {
      var st = S.drill(d.id);
      grid.appendChild(h('button', { class: 'card drill-card', 'data-drill': d.id, onclick: function () { UI.go('drill/' + d.id); } },
        h('div', { class: 'ic' }, PA.icon(d.icon, 24)),
        h('div', { class: 'grow' }, h('b', { text: d.title }), h('p', { text: d.desc }),
          h('div', { class: 'meta', text: st.plays ? '练过 ' + st.plays + ' 轮 · 最好 ' + pct(st.best) + ' · 累计正确率 ' + pct(st.total ? st.sum / st.total : 0) : '每轮 ' + d.total + ' 题 · 还没练过' }))));
    });
    grid.appendChild(h('button', { class: 'card drill-card', onclick: function () { UI.go('sim'); } },
      h('div', { class: 'ic' }, PA.icon('play', 24)),
      h('div', { class: 'grow' }, h('b', { text: '逐根回放' }), h('p', { text: '完整的模拟交易：一根一根地走，自己下单、设止损、管理持仓。' }), h('div', { class: 'meta', text: '在「模拟」页' }))));
    page.appendChild(grid);
    view.appendChild(page);
  });

  /* ================= 一轮训练 ================= */
  UI.route('drill', function (args, view) {
    var def = DRILLS.filter(function (d) { return d.id === args[0]; })[0];
    if (!def) return UI.go('drills');
    var page = h('div', { class: 'page' });
    view.appendChild(page);
    var pos = 0, st = { right: 0, r: 0 }, chart = null, keyFn = null, alive = true;

    function onKey(e) {
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.modal-bg')) return;
      if (keyFn && keyFn(e)) { e.preventDefault(); return; }
      var n = parseInt(e.key, 10);
      if (n >= 1 && n <= 5) { var b = page.querySelectorAll('.q-opt')[n - 1]; if (b && !b.disabled) b.click(); }
      else if (e.key === 'Enter' || e.key === ' ') { var nb = page.querySelector('#q-next'); if (nb) { e.preventDefault(); nb.click(); } }
    }
    document.addEventListener('keydown', onKey);
    UI.onLeave(function () { alive = false; document.removeEventListener('keydown', onKey); if (chart) chart.destroy(); });

    function show(D) {
      if (!alive) return;
      if (chart) { chart.destroy(); chart = null; }
      keyFn = null;
      PA.clear(page);
      if (pos >= def.total) return finish(D);
      page.appendChild(h('div', { class: 'q-top' },
        h('button', { class: 'iconbtn', 'aria-label': '退出训练', onclick: function () { UI.go('drills'); } }, PA.icon('x', 20)),
        h('div', { class: 'bar' }, h('i', { style: 'width:' + (pos / def.total * 100) + '%' })),
        h('span', { class: 'q-count', text: def.title + ' · ' + (pos + 1) + ' / ' + def.total })));
      var host = h('div', { class: 'k-host' }), textEl = h('div', { class: 'drill-q' }), body = h('div'), after = h('div');
      page.appendChild(h('div', { class: 'drill-chart' }, host));
      page.appendChild(textEl); page.appendChild(body); page.appendChild(after);
      var q = {
        host: host, body: body,
        chart: function (c) { chart = c; return c; },
        text: function (t) { textEl.textContent = t; },
        keys: function (fn) { keyFn = fn; },
        /* ans = 正确选项的下标; -1 表示没有唯一答案, 由回调自己判断 */
        options: function (labels, ans, onPick, layout) {
          var box = h('div', { class: layout === 'list' ? 'q-opts' : 'opt-grid' + (layout === 'three' || labels.length === 3 ? ' three' : '') });
          labels.forEach(function (lab, k) {
            var b = h('button', { class: 'q-opt', onclick: function () {
              Array.prototype.forEach.call(box.children, function (x, xi) {
                x.disabled = true;
                if (ans >= 0) x.classList.add(xi === ans ? 'right' : x === b ? 'wrong' : 'dim');
                else if (x !== b) x.classList.add('dim');
              });
              onPick(k === ans, k);
            } }, layout === 'list' ? h('span', { class: 'k', text: String(k + 1) }) : null, h('span', { text: lab }));
            box.appendChild(b);
          });
          body.appendChild(box);
        },
        done: function (ok, html, kind, r) {
          if (ok) st.right++;
          st.r += r || 0;
          keyFn = null;
          after.appendChild(h('div', { class: 'verdict ' + (kind || (ok ? 'good' : 'bad')), html: '<b>' + (kind === 'neutral' ? '' : ok ? '对。' : '不对。') + '</b>' + html }));
          after.appendChild(h('div', { class: 'q-next' }, h('button', { class: 'btn pri big', id: 'q-next', onclick: function () { pos++; show(D); } }, pos + 1 >= def.total ? '看结果' : '下一题', h('kbd', { text: '回车' }))));
          after.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
      };
      try { def.ask(q, D); }
      catch (e) { textEl.textContent = '这一题出错了：' + e.message; q.done(false, '跳过这一题。', 'neutral'); }
    }

    function finish() {
      var p = st.right / def.total, stars = p >= 0.9 ? 3 : p >= 0.7 ? 2 : p >= 0.5 ? 1 : 0;
      S.drillDone(def.id, st.right, def.total);
      var msg = stars === 3 ? '眼力很准' : stars === 2 ? '不错，再练会更快' : stars === 1 ? '及格，还要多看图' : '没关系，多练几轮就有感觉了';
      page.appendChild(h('div', { class: 'result' },
        UI.stars(stars, 44, 'big-stars'),
        h('h2', { text: msg }),
        h('div', { class: 'score', text: def.sum ? def.sum(st) : '答对 ' + st.right + ' / ' + def.total }),
        h('div', { class: 'btns' },
          h('button', { class: 'btn big', onclick: function () { UI.go('drills'); } }, '换一个训练'),
          h('button', { class: 'btn pri big', id: 'again', onclick: function () { pos = 0; st = { right: 0, r: 0 }; start(); } }, '再来一轮'))));
    }

    function start() {
      if (!def.real) return show(null);
      PA.clear(page).appendChild(h('div', { class: 'empty', text: '载入行情…' }));
      data().then(show, function (e) { PA.clear(page).appendChild(h('div', { class: 'empty', text: '行情载入失败：' + e.message })); });
    }
    start();
  }, { tab: 'drills', focus: true });
})();
