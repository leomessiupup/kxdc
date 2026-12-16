/* K线道场 — 仓位: 选市场和品种, 填本金、杠杆、入场和止损, 算出该开多少; 再用凯利公式看这个风险合不合适 */
(function () {
  var PA = window.PA, h = PA.h, UI = PA.ui, S = PA.store, P = PA.pos;

  function num(v) { var x = parseFloat(String(v == null ? '' : v).replace(/[,，\s]/g, '')); return isFinite(x) ? x : NaN; }
  function trim(x, d) { return isFinite(x) ? String(Math.round(x * Math.pow(10, d)) / Math.pow(10, d)) : ''; }
  function mul(x) { return isFinite(x) ? '×' + (x >= 100 ? P.fmt(x, 0) : x >= 10 ? P.fmt(x, 1) : P.fmt(x, 2, 2)) : '—'; }

  function load() {
    var s = S.get('pos');
    if (!s || typeof s !== 'object') s = {};
    ['inst', 'cap', 'lev', 'px', 'ov', 'riskAmt'].forEach(function (k) { if (!s[k] || typeof s[k] !== 'object') s[k] = {}; });
    s.market = P.market(s.market).id;
    if (s.riskMode !== 'amt') s.riskMode = 'pct';
    if (!(s.riskPct > 0)) s.riskPct = 1;
    if (!s.kelly || !(s.kelly.p > 0) || !(s.kelly.b > 0)) s.kelly = { p: 45, b: 2 };
    return s;
  }

  UI.route('pos', function (args, view) {
    var st = load();
    var page = h('div', { class: 'page wide' });
    view.appendChild(page);
    var ro = null, outEl, kOut, chartWrap, lastCalc = null, chartGeo = null;
    UI.onLeave(function () { if (ro) ro.disconnect(); });
    function commit() { S.set('pos', st); }

    function cur() {
      var market = P.market(st.market), inst = P.inst(market.id, st.inst[market.id]);
      var spec = P.spec(inst, st.ov[inst.id]);
      var cap = st.cap[spec.ccy] > 0 ? st.cap[spec.ccy] : P.DEFAULT_CAPITAL[spec.ccy];
      var lev = st.lev[inst.id] >= 1 ? st.lev[inst.id] : spec.lev;
      var mine = st.px[inst.id], px = mine || inst.px;
      return { market: market, inst: inst, spec: spec, ccy: spec.ccy, ccyName: P.CCY[spec.ccy] || spec.ccy, cap: cap, lev: lev, px: px, example: !mine };
    }

    /* ---------- 小部件 ---------- */
    function field(label, hint, control, cls) {
      var target = control.querySelector ? control.querySelector('input,select') : null;
      return h('div', { class: 'field' + (cls ? ' ' + cls : '') }, h('label', { for: target && target.id ? target.id : null }, h('span', { text: label }), hint ? h('span', { class: 'hint', text: hint }) : null), control);
    }
    function input(id, value, suffix, onInput, ph) {
      var el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', id: id, value: value == null || value === '' || (typeof value === 'number' && !isFinite(value)) ? '' : String(value), placeholder: ph || '' });
      el.addEventListener('input', function () { onInput(num(el.value), el); });
      el.addEventListener('focus', function () { try { el.select(); } catch (e) { /* 忽略 */ } });
      return h('div', { class: 'inp' }, el, suffix ? h('span', { class: 'suf', text: suffix }) : null);
    }
    function chipRow(items, isOn, onPick) {
      return h('div', { class: 'chips mt8' }, items.map(function (it) {
        return h('button', { class: 'chip' + (isOn(it[0]) ? ' on' : ''), text: it[1], onclick: function () { onPick(it[0]); } });
      }));
    }

    /* ---------- 整页 ---------- */
    function build() {
      if (ro) { ro.disconnect(); ro = null; }
      PA.clear(page);
      var c = cur(), sp = c.spec;
      page.appendChild(h('div', { class: 'row wrap' },
        h('h1', { class: 'title grow', text: '仓位计算' }),
        h('button', { class: 'btn sm', id: 'pos-journal', onclick: function () { UI.go('journal'); } }, PA.icon('cards', 15), '交易日志' + (S.journal().length ? '（' + S.journal().length + '）' : ''))));
      page.appendChild(h('p', { class: 'sub', text: '先定这一笔最多亏多少，再倒推该开多少。杠杆只决定占用多少保证金，不决定风险。' }));

      /* 市场类型 */
      page.appendChild(h('div', { class: 'chips mt16', id: 'pos-markets', role: 'tablist' }, P.MARKETS.map(function (m) {
        return h('button', { class: 'chip' + (m.id === c.market.id ? ' on' : ''), 'data-market': m.id, text: m.name, onclick: function () { st.market = m.id; commit(); build(); } });
      })));

      var grid = h('div', { class: 'pos-grid' });
      page.appendChild(grid);

      /* ----- 左: 输入 ----- */
      var form = h('div', { class: 'card pad pos-form' });
      grid.appendChild(form);

      var sel = h('select', { id: 'pos-inst', 'aria-label': '品种' });
      var groups = {}, order = [];
      c.market.items.forEach(function (it) { var g = it.group || ''; if (!groups[g]) { groups[g] = []; order.push(g); } groups[g].push(it); });
      order.forEach(function (g) {
        var host = g ? h('optgroup', { label: g }) : sel;
        groups[g].forEach(function (it) { var o = h('option', { value: it.id, text: it.name }); if (it.id === c.inst.id) o.selected = true; host.appendChild(o); });
        if (g) sel.appendChild(host);
      });
      sel.addEventListener('change', function () { st.inst[c.market.id] = sel.value; commit(); build(); });

      var fields = h('div', { class: 'fields' });
      form.appendChild(fields);
      fields.appendChild(field('品种', c.market.sub, h('div', { class: 'inp' }, sel), 'full'));

      fields.appendChild(field('本金', null, input('pos-cap', c.cap, c.ccyName, function (v) { if (v > 0) st.cap[c.ccy] = v; else delete st.cap[c.ccy]; commit(); update(); })));

      var levHint = h('span', { class: 'hint' });
      function paintLevHint() { var L = cur().lev; levHint.textContent = sp.mode === 'margin' ? '≈ ' + P.fmt(L, 1) + ' 倍杠杆' : '保证金 ' + P.fmt(100 / L, 2) + '%'; }
      var levInput = sp.mode === 'margin'
        ? input('pos-lev', trim(100 / c.lev, 2), '%', function (v) { if (v > 0 && v <= 100) st.lev[c.inst.id] = 100 / v; else delete st.lev[c.inst.id]; commit(); paintLevHint(); update(); })
        : input('pos-lev', trim(c.lev, 2), '倍', function (v) { if (v >= 1) st.lev[c.inst.id] = v; else delete st.lev[c.inst.id]; commit(); paintLevHint(); paintLevChips(); update(); });
      var levField = h('div', { class: 'field' }, h('label', { for: 'pos-lev' }, h('span', { text: sp.mode === 'margin' ? '保证金比例' : '杠杆' }), levHint), levInput);
      fields.appendChild(levField);
      paintLevHint();
      var levChips = null;
      function paintLevChips() {
        if (!levChips) return;
        var L = cur().lev;
        Array.prototype.forEach.call(levChips.children, function (b) { b.classList.toggle('on', +b.getAttribute('data-lev') === L); });
      }
      if (sp.mode === 'lev') {
        var opts = [1, 2, 3, 5, 10, 20, 50, 100, 125].filter(function (x) { return x <= (sp.maxLev || 100); });
        if (opts.length > 8) opts = opts.filter(function (x) { return x !== 2; });
        levChips = h('div', { class: 'chips', id: 'pos-levs' }, opts.map(function (x) {
          return h('button', { class: 'chip', 'data-lev': String(x), text: x + '×', onclick: function () { st.lev[c.inst.id] = x; commit(); levInput.querySelector('input').value = String(x); paintLevHint(); paintLevChips(); update(); } });
        }));
        fields.appendChild(h('div', { class: 'field full', style: 'margin-top:-4px' }, levChips));
        paintLevChips();
      }

      /* 每笔风险 */
      var riskCtl = h('div');
      function paintRisk() {
        PA.clear(riskCtl);
        if (st.riskMode === 'pct') {
          riskCtl.appendChild(input('pos-risk', st.riskPct, '% 本金', function (v) { if (v > 0) { st.riskPct = v; commit(); } paintRiskChips(); update(); }));
          riskCtl.appendChild(h('div', { class: 'chips mt8', id: 'pos-risks' }, [0.5, 1, 2, 3].map(function (x) {
            return h('button', { class: 'chip', 'data-risk': String(x), text: x + '%', onclick: function () { st.riskPct = x; commit(); paintRisk(); update(); } });
          })));
          paintRiskChips();
        } else {
          var amt = st.riskAmt[c.ccy] > 0 ? st.riskAmt[c.ccy] : Math.round(cur().cap * st.riskPct) / 100;
          riskCtl.appendChild(input('pos-risk', amt, c.ccyName, function (v) { if (v > 0) st.riskAmt[c.ccy] = v; else delete st.riskAmt[c.ccy]; commit(); update(); }));
        }
      }
      function paintRiskChips() {
        var box = riskCtl.querySelector('#pos-risks');
        if (box) Array.prototype.forEach.call(box.children, function (b) { b.classList.toggle('on', +b.getAttribute('data-risk') === st.riskPct); });
      }
      fields.appendChild(h('div', { class: 'field full' },
        h('div', { class: 'f-label' }, h('span', { text: '这一笔最多亏' }), UI.seg([['pct', '按比例'], ['amt', '按金额']], st.riskMode, function (v) { st.riskMode = v; commit(); paintRisk(); update(); })),
        riskCtl));
      paintRisk();

      /* 价格 */
      function setPx(i, v, el) {
        var a = (st.px[c.inst.id] || c.inst.px).slice();
        a[i] = v > 0 ? v : null;
        st.px[c.inst.id] = a; commit();
        var tag = form.querySelector('#pos-example'); if (tag) tag.textContent = '';
        update();
      }
      fields.appendChild(field('入场价', null, input('pos-entry', c.px[0], null, function (v, el) { setPx(0, v, el); })));
      fields.appendChild(field('止损价', null, input('pos-stop', c.px[1], null, function (v, el) { setPx(1, v, el); })));
      fields.appendChild(field('目标价', '可不填', input('pos-target', c.px[2], null, function (v, el) { setPx(2, v, el); }), 'full'));
      form.appendChild(h('p', { class: 'note mt8', id: 'pos-example', text: c.example ? '上面是示例价格，换成你自己的。止损在入场价下方算做多，在上方算做空。' : '止损在入场价下方算做多，在上方算做空。' }));

      /* 合约规格与成本 */
      function ovInput(key, label, hint, suffix, d) {
        return field(label, hint, input('pos-' + key, trim(sp[key], d == null ? 8 : d), suffix, function (v) {
          var o = st.ov[c.inst.id] || (st.ov[c.inst.id] = {});
          if (v >= 0 && !(v === 0 && (key === 'mult' || key === 'step'))) o[key] = v; else delete o[key];
          if (key === 'step') o.min = o.step;
          commit(); update();
        }));
      }
      var adv = h('details', { class: 'adv', id: 'pos-adv' },
        h('summary', null, h('span', { text: '合约规格与成本' }), h('span', { class: 'hint', text: '乘数 ' + P.fmt(sp.mult, 8) + ' · 每' + sp.unit + '最小 ' + P.fmt(sp.step, 8) })),
        h('div', { class: 'fields mt12' },
          ovInput('mult', '合约乘数', '价格动 1，每' + sp.unit + '盈亏'),
          ovInput('step', '最小下单量', null, sp.unit),
          ovInput('tick', '最小变动（1 跳）'),
          ovInput('slip', '点差 + 滑点', '来回合计', '跳'),
          ovInput('fee', '手续费率', '单边', '%'),
          ovInput('feeFix', '固定手续费', '每' + sp.unit + '单边', c.ccyName),
          sp.iso ? ovInput('mmr', '维持保证金率', '估算强平价用', '%') : null),
        h('div', { class: 'row mt12', style: 'justify-content:space-between;flex-wrap:wrap' },
          h('span', { class: 'note', text: '规格和费率会变，以交易所和你的经纪商为准。' }),
          h('button', { class: 'btn sm', onclick: function () { delete st.ov[c.inst.id]; delete st.lev[c.inst.id]; commit(); build(); } }, '恢复默认')));
      if (st.ov[c.inst.id] || c.inst.custom) adv.setAttribute('open', '');
      form.appendChild(adv);
      form.appendChild(h('p', { class: 'note mt12', text: c.market.note }));

      /* ----- 右: 结果 ----- */
      outEl = h('div', { class: 'pos-out', id: 'pos-out' });
      grid.appendChild(outEl);

      /* ----- 凯利 ----- */
      page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '这个风险合适吗：凯利公式' })));
      var kCard = h('div', { class: 'card pad' });
      page.appendChild(kCard);
      var kp = input('k-p', st.kelly.p, '%', function (v) { if (v > 0 && v < 100) { st.kelly.p = v; commit(); } paintKelly(); });
      var kb = input('k-b', st.kelly.b, '倍', function (v) { if (v > 0) { st.kelly.b = v; commit(); } paintKelly(); });
      var trades = S.allTrades(), ts = PA.sim.stats(trades);
      function setKelly(p, b) {
        st.kelly.p = Math.round(p * 1000) / 10; st.kelly.b = Math.round(b * 100) / 100; commit();
        kp.querySelector('input').value = String(st.kelly.p); kb.querySelector('input').value = String(st.kelly.b);
        paintKelly();
      }
      kCard.appendChild(h('div', { class: 'fields' },
        field('胜率', '赢的笔数 ÷ 总笔数', kp),
        field('盈亏比', '平均盈利 ÷ 平均亏损', kb)));
      kCard.appendChild(h('div', { class: 'chips mt12' },
        h('button', { class: 'chip', id: 'k-from-trade', onclick: function () {
          if (lastCalc && lastCalc.ok && lastCalc.target && lastCalc.target.rrNet > 0) { setKelly(st.kelly.p / 100, lastCalc.target.rrNet); UI.toast('已填入这一单扣除成本后的盈亏比'); }
          else UI.toast('先在上面填好入场、止损和目标价');
        } }, '用这一单的盈亏比'),
        h('button', { class: 'chip', id: 'k-from-sim', onclick: function () {
          if (!(ts.wins > 0 && ts.losses > 0)) return UI.toast('模拟交易里还没有足够的盈亏记录');
          setKelly(ts.winRate, ts.avgWin / ts.avgLoss);
          UI.toast(ts.n < 30 ? '已填入 ' + ts.n + ' 笔模拟交易的数据。样本少于 30 笔，仅供参考' : '已填入 ' + ts.n + ' 笔模拟交易的数据', null, 3200);
        } }, '用我的模拟成绩' + (ts.n ? '（' + ts.n + ' 笔）' : ''))));
      kCard.appendChild(h('p', { class: 'note mt12', text: '凯利比例 = 胜率 −（1 − 胜率）÷ 盈亏比。它给出的是让长期资金增长最快的每笔风险，也是不该超过的上限。' }));
      kOut = h('div', { id: 'k-out' });
      kCard.appendChild(kOut);
      chartWrap = h('div', { class: 'kelly-chart', id: 'k-chart' });
      kCard.appendChild(chartWrap);
      kCard.appendChild(h('p', { class: 'note', id: 'k-legend' }));
      var kTables = h('div', { id: 'k-tables' });
      page.appendChild(kTables);
      bindChart();
      if (window.ResizeObserver) { ro = new ResizeObserver(function () { paintChart(); }); ro.observe(chartWrap); }

      page.appendChild(h('div', { class: 'card pad prose mt24', html: PA.rich(
        '**怎么读这些数字**\n\n' +
        '- **仓位** = 这一笔最多亏的钱 ÷ 每单位打到止损的亏损（价差 × 合约乘数 + 手续费和滑点），再向下取整到最小下单量。\n' +
        '- **杠杆**不改变这一笔的风险，只改变占用的保证金和强平价的远近。强平价是按逐仓、不计资金费率估算的，各交易所的算法略有不同。\n' +
        '- **凯利公式**假设你准确知道自己的胜率和盈亏比，而且每一笔互相独立。现实里这两个数字是估计出来的，所以全凯利是**上限**，不是建议；超过 2 倍凯利，长期必然亏损。\n' +
        '- 表里的「100 笔后」来自随机模拟，只是为了让你对回撤有感觉，不是对未来的预测。\n' +
        '- 这里的一切都**不构成投资建议**。') }));

      update();
    }

    /* ---------- 结果 ---------- */
    function riskFrac(c) {
      if (st.riskMode === 'pct') return st.riskPct / 100;
      var amt = st.riskAmt[c.ccy] > 0 ? st.riskAmt[c.ccy] : c.cap * st.riskPct / 100;
      return amt / c.cap;
    }
    function update() {
      var c = cur(), sp = c.spec, cc = ' ' + c.ccyName;
      var a = { capital: c.cap, riskMode: st.riskMode, riskPct: st.riskPct, riskAmt: st.riskAmt[c.ccy] > 0 ? st.riskAmt[c.ccy] : c.cap * st.riskPct / 100,
        entry: c.px[0], stop: c.px[1], target: c.px[2], lev: c.lev };
      ['mult', 'step', 'min', 'tick', 'inv', 'fee', 'feeFix', 'slip', 'mmr', 'mode', 'iso', 'digits'].forEach(function (k) { a[k] = sp[k]; });
      var r = lastCalc = P.calc(a);
      PA.clear(outEl);
      if (!r.ok) {
        outEl.appendChild(h('div', { class: 'card pad empty', id: 'pos-need', text: r.need }));
        paintKelly();
        return;
      }
      var qd = P.decimals(sp.step), pd = sp.digits == null ? 2 : sp.digits;
      var long = r.side === 'long';
      outEl.appendChild(h('div', { class: 'card pos-head' },
        h('div', { class: 'k' }, h('span', { class: 'side ' + r.side, id: 'pos-side', text: long ? '做多' : '做空' }), h('span', { text: '建议开仓' })),
        h('div', { class: 'pos-big', id: 'pos-qty' }, P.fmt(r.qty, qd, qd), h('small', { text: sp.unit })),
        h('div', { class: 'small muted mt8', text: r.qty > 0
          ? '名义价值 ' + P.money(r.notional) + cc + ' · 实际杠杆 ' + P.fmt(r.effLev, 2) + ' 倍'
          : '按现在的设置，一' + sp.unit + '也开不了' })));

      var t = r.target;
      outEl.appendChild(h('div', { class: 'tiles mt12 two' },
        tile('打到止损', r.qty > 0 ? '−' + P.money(r.loss) : '—', r.qty > 0 ? '本金的 ' + P.pct(r.lossPct) : '', 'neg', 'pos-loss'),
        tile('到达目标', t && r.qty > 0 ? '+' + P.money(t.profit) : '—', t ? (r.qty > 0 ? '本金的 ' + P.pct(t.profitPct) : '') : '填入目标价', t && t.profit > 0 ? 'pos' : '', 'pos-profit'),
        tile('占用保证金', r.qty > 0 ? P.money(r.margin) : '—', r.qty > 0 ? '本金的 ' + P.pct(r.marginPct, 1) : '', '', 'pos-margin'),
        tile('盈亏比', t ? P.fmt(t.rr, 2) : '—', t ? '扣成本后 ' + P.fmt(t.rrNet, 2) : '目标 ÷ 止损', '', 'pos-rr')));

      r.warn.forEach(function (w) {
        outEl.appendChild(h('div', { class: 'alert ' + w.lvl, 'data-warn': w.k }, PA.icon(w.lvl === 'bad' ? 'x' : 'info', 18), h('span', { text: w.text })));
      });

      var rows = [];
      rows.push(['止损距离', P.fmt(r.dist, pd) + '（' + P.pct(r.distPct) + (isFinite(r.distTicks) && r.distTicks >= 1 ? ' · ' + P.fmt(r.distTicks, 0) + ' 跳' : '') + '）']);
      rows.push(['每' + sp.unit + '打到止损亏', P.money(r.loss1) + cc]);
      if (r.cost1 > 0) rows.push(['其中手续费和滑点', P.money(r.cost1) + cc + '（' + P.pct(r.costShare, 0) + '）']);
      rows.push(['按风险可开 / 保证金最多可开', P.fmt(r.qtyRisk, qd) + ' / ' + P.fmt(r.qtyMargin, qd) + ' ' + sp.unit]);
      if (r.liq != null) rows.push(['逐仓强平价（估）', P.fmt(r.liq, pd) + '（距入场 ' + P.pct(r.liqPct) + '）']);
      if (!sp.iso && r.call != null && r.qty > 0) rows.push(['追加保证金线（估）', P.fmt(r.call, pd) + '（距入场 ' + P.pct(r.callPct) + '）']);
      if (r.wipe != null) rows.push(['本金亏完的价格', P.fmt(r.wipe, pd) + '（距入场 ' + P.pct(r.wipePct) + '）']);
      else if (r.qty > 0) rows.push(['本金亏完的价格', long ? '跌到 0 也亏不完' : '—']);
      outEl.appendChild(h('div', { class: 'card kv-list mt12' }, rows.map(function (x) { return h('div', { class: 'kv-row' }, h('span', { text: x[0] }), h('b', { text: x[1] })); })));
      if (r.qty > 0) outEl.appendChild(h('button', { class: 'btn block mt12', id: 'pos-log', onclick: function () {
        UI.journalDraft({ name: c.inst.name, entry: a.entry, stop: a.stop, target: isFinite(a.target) ? a.target : null, qty: r.qty, unit: sp.unit });
      } }, PA.icon('cards', 16), '把这一单记入交易日志'));
      paintKelly();
    }
    function tile(k, v, s, cls, id) {
      return h('div', { class: 'card tile' }, h('div', { class: 'k', text: k }), h('div', { class: 'v' + (cls ? ' ' + cls : ''), id: id, text: v }), h('div', { class: 's', text: s || ' ' }));
    }

    /* ---------- 凯利 ---------- */
    var K = null, fNow = 0.01;
    function paintKelly() {
      var c = cur();
      K = P.kelly(st.kelly.p / 100, st.kelly.b);
      fNow = riskFrac(c);
      PA.clear(kOut);
      var tables = page.querySelector('#k-tables'), legend = page.querySelector('#k-legend');
      PA.clear(tables);
      if (!K.ok) { kOut.appendChild(h('div', { class: 'empty', text: '填入胜率（0 ~ 100）和盈亏比' })); chartWrap.style.display = 'none'; legend.textContent = ''; return; }
      var neg = K.f <= 0;
      kOut.appendChild(h('div', { class: 'tiles mt16' },
        tile('每笔的期望', PA.fmtR(K.ev), neg ? '负期望：做得越多亏得越多' : '平均每笔赚 ' + P.fmt(K.ev, 2) + ' 个风险单位', K.ev > 0 ? 'pos' : 'neg', 'k-ev'),
        tile('保本胜率', P.pct(K.be, 1), '盈亏比 ' + P.fmt(K.b, 2) + ' 时至少要这么高', '', 'k-be'),
        tile('全凯利', neg ? '不下注' : P.pct(K.f, 1), neg ? '凯利比例为负' : '半凯利 ' + P.pct(K.f / 2, 1) + ' · ¼ 凯利 ' + P.pct(K.f / 4, 1), '', 'k-full'),
        tile('你现在的每笔风险', P.pct(fNow, 2), neg ? '' : '相当于 ' + P.fmt(fNow / K.f, 2) + ' 倍凯利', !neg && fNow > K.f ? 'neg' : '', 'k-now')));
      if (neg) {
        chartWrap.style.display = 'none'; legend.textContent = '';
        kOut.appendChild(h('div', { class: 'alert bad' }, PA.icon('x', 18), h('span', { text: '胜率 ' + P.fmt(st.kelly.p, 1) + '%、盈亏比 ' + P.fmt(K.b, 2) + ' 的期望是负的。仓位管理救不了负期望的方法：先把胜率提到 ' + P.pct(K.be, 0) + ' 以上，或者把盈亏比做大。' })));
        return;
      }
      if (fNow > 2 * K.f) kOut.appendChild(h('div', { class: 'alert bad' }, PA.icon('x', 18), h('span', { text: '你现在的每笔风险超过了 2 倍凯利。即使方法本身是赚钱的，押这么大长期也会把账户亏光。' })));
      else if (fNow > K.f) kOut.appendChild(h('div', { class: 'alert warn' }, PA.icon('info', 18), h('span', { text: '你现在的每笔风险超过了全凯利：承担了更大的回撤，长期增长反而更慢。' })));
      chartWrap.style.display = '';
      legend.textContent = '横轴是每笔风险占本金的比例，纵轴是长期来看平均每笔的资金增长。¼、½、1× 分别是四分之一、半、全凯利；空心圆是你现在的每笔风险。曲线在全凯利处最高，超过 2 倍凯利后落到零以下。';
      paintChart();

      /* 对比表 */
      var levels = [['你现在', fNow, false], ['¼ 凯利', K.f / 4, true], ['半凯利', K.f / 2, true], ['全凯利', K.f, true]];
      var tb = h('table', { class: 'tbl', id: 'k-compare' },
        h('tr', null, h('th', { text: '每笔风险' }), h('th', { text: '比例' }), h('th', { text: '100 笔后（中位数）' }), h('th', { text: '运气差时（5% 分位）' }), h('th', { text: '最大回撤（中位数）' }), h('th', { text: '回撤超 30% 的概率' }), h('th', { text: '' })),
        levels.map(function (L) {
          var f = Math.min(L[1], 0.99), m = P.simulate({ p: K.p, b: K.b, f: f, n: 100, paths: 1500 });
          return h('tr', null,
            h('td', { text: L[0] }), h('td', { text: P.pct(f, 2) }),
            h('td', null, h('b', { class: m.median >= 1 ? 'pos' : 'neg', text: mul(m.median) })),
            h('td', { class: m.p5 >= 1 ? '' : 'neg', text: mul(m.p5) }),
            h('td', { text: P.pct(m.ddMedian, 0) }), h('td', { text: P.pct(m.dd30, 0) }),
            h('td', null, L[2] ? h('button', { class: 'btn sm', 'data-apply': L[0], onclick: function () {
              st.riskMode = 'pct'; st.riskPct = Math.max(0.01, Math.round(f * 10000) / 100); commit(); build();
              UI.toast('每笔风险已设为 ' + st.riskPct + '%');
            } }, '套用') : null));
        }));
      tables.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '押多大，差别有多大' }), h('span', { class: 'tiny muted', text: '随机模拟 1500 次，每次 100 笔' })));
      tables.appendChild(h('div', { class: 'card tbl-wrap' }, tb));

      /* 连亏表 */
      var q = 1 - K.p;
      var sb = h('table', { class: 'tbl', id: 'k-streak' },
        h('tr', null, h('th', { text: '连续亏损' }), h('th', { text: '100 笔里出现的概率' }), h('th', { text: '按你现在的风险，账户回撤' }), h('th', { text: '按全凯利，账户回撤' })),
        [3, 5, 8, 10, 15, 20].map(function (k) {
          var pr = P.runProb(q, k, 100);
          return h('tr', null, h('td', { text: k + ' 笔' }),
            h('td', { text: pr < 0.001 ? '不到 0.1%' : pr > 0.999 ? '几乎必然' : P.pct(pr, pr < 0.1 ? 1 : 0) }),
            h('td', { text: '−' + P.pct(1 - Math.pow(1 - Math.min(fNow, 0.99), k), 1) }),
            h('td', { text: '−' + P.pct(1 - Math.pow(1 - Math.min(K.f, 0.99), k), 1) }));
        }));
      tables.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '连续亏损会有多疼' }), h('span', { class: 'tiny muted', text: '胜率 ' + P.fmt(st.kelly.p, 1) + '% 时' })));
      tables.appendChild(h('div', { class: 'card tbl-wrap' }, sb));
    }

    /* 增长率曲线: 一条 2px 的线, 零轴, 四个标记, 十字线 + 提示 */
    function paintChart() {
      chartGeo = null;
      if (!K || !K.ok || K.f <= 0 || chartWrap.style.display === 'none') return;
      var W = chartWrap.clientWidth, H = chartWrap.clientHeight;
      if (!W || !H) return;
      var xmax = Math.min(0.99, Math.max(K.f * 2.25, fNow * 1.25, 0.02));
      var pl = 10, pr = 56, pt = 30, pb = 30, pw = W - pl - pr, ph = H - pt - pb, N = 120, i;
      var g = function (f) { return P.growth(K.p, K.b, f) * 100; };
      var gmax = g(K.f), gmin = Math.max(g(xmax), -gmax * 1.1);
      if (gmin > -gmax * 0.25) gmin = -gmax * 0.25;
      var X = function (f) { return pl + pw * f / xmax; }, Y = function (v) { return pt + ph * (gmax * 1.12 - v) / (gmax * 1.12 - gmin); };
      var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="每笔风险与长期增长率的关系">';
      // 横向网格 + 右侧刻度
      var span = gmax * 1.12 - gmin, step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].filter(function (x) { return span / x <= 5; })[0] || 100;
      for (var v = Math.ceil(gmin / step) * step; v <= gmax * 1.12; v += step) {
        var y = Math.round(Y(v)) + 0.5, zero = Math.abs(v) < step / 1000;
        s += '<line x1="' + pl + '" x2="' + (pl + pw) + '" y1="' + y + '" y2="' + y + '" stroke="var(' + (zero ? '--faint' : '--line') + ')" stroke-width="1"' + (zero ? '' : ' stroke-dasharray="2 4"') + '/>';
        s += '<text x="' + (pl + pw + 8) + '" y="' + (y + 4) + '" font-size="11" fill="var(--mute)">' + (v > step / 1000 ? '+' : zero ? '' : '−') + P.fmt(Math.abs(v), 2) + '%</text>';
      }
      // 横轴刻度
      var xs = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25].filter(function (x) { return xmax / x <= (W < 480 ? 4.5 : 7); })[0] || 0.5;
      for (var f = 0; f <= xmax + 1e-9; f += xs) {
        s += '<text x="' + X(f).toFixed(1) + '" y="' + (H - 9) + '" font-size="11" fill="var(--mute)" text-anchor="' + (f === 0 ? 'start' : 'middle') + '">' + P.fmt(f * 100, 1) + '%</text>';
      }
      // 曲线
      var d = '';
      for (i = 0; i <= N; i++) { var fx = xmax * i / N, gy = Math.max(g(fx), gmin - span); d += (i ? 'L' : 'M') + X(fx).toFixed(1) + ' ' + Y(gy).toFixed(1) + ' '; }
      s += '<clipPath id="kc-clip"><rect x="' + pl + '" y="' + (pt - 6) + '" width="' + pw + '" height="' + (ph + 8) + '"/></clipPath>';
      s += '<path d="' + d + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" clip-path="url(#kc-clip)"/>';
      // 标记
      [[K.f / 4, '¼'], [K.f / 2, '½'], [K.f, '1×']].forEach(function (m) {
        var cx = X(m[0]), cy = Y(g(m[0]));
        s += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="4.5" fill="var(--accent)" stroke="var(--card)" stroke-width="2"/>';
        s += '<text x="' + cx.toFixed(1) + '" y="' + (cy - 11).toFixed(1) + '" font-size="12" font-weight="700" fill="var(--ink)" text-anchor="middle">' + m[1] + '</text>';
      });
      if (fNow <= xmax) {
        var nx = X(fNow), nyv = g(fNow), ny = Y(Math.max(nyv, gmin));
        s += '<line x1="' + nx.toFixed(1) + '" x2="' + nx.toFixed(1) + '" y1="' + (pt + ph) + '" y2="' + ny.toFixed(1) + '" stroke="var(--ink)" stroke-width="1" stroke-dasharray="3 3" opacity=".55"/>';
        s += '<circle cx="' + nx.toFixed(1) + '" cy="' + ny.toFixed(1) + '" r="5.5" fill="var(--card)" stroke="var(--ink)" stroke-width="2"/>';
      }
      s += '<line id="kc-x" y1="' + pt + '" y2="' + (pt + ph) + '" stroke="var(--faint)" stroke-width="1" visibility="hidden"/>';
      s += '<circle id="kc-dot" r="4.5" fill="var(--accent)" stroke="var(--card)" stroke-width="2" visibility="hidden"/>';
      s += '</svg>';
      chartWrap.innerHTML = s;
      chartWrap.appendChild(h('div', { class: 'curve-tip', style: 'display:none' }));
      chartGeo = { X: X, Y: Y, g: g, pl: pl, pw: pw, xmax: xmax, gmin: gmin };
    }
    function bindChart() {
      function move(e) {
        if (!chartGeo) return;
        var G = chartGeo, r = chartWrap.getBoundingClientRect(), x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
        var f = PA.clamp((x - G.pl) / G.pw, 0, 1) * G.xmax, gv = G.g(f), cx = G.X(f);
        var line = chartWrap.querySelector('#kc-x'), dot = chartWrap.querySelector('#kc-dot'), tip = chartWrap.querySelector('.curve-tip');
        if (!line || !tip) return;
        line.setAttribute('x1', cx); line.setAttribute('x2', cx); line.setAttribute('visibility', 'visible');
        dot.setAttribute('cx', cx); dot.setAttribute('cy', G.Y(Math.max(gv, G.gmin))); dot.setAttribute('visibility', gv >= G.gmin ? 'visible' : 'hidden');
        tip.style.display = '';
        tip.innerHTML = '每笔风险 <b>' + P.pct(f, 2) + '</b>（' + P.fmt(f / K.f, 2) + ' 倍凯利）<br>平均每笔增长 ' + (gv >= 0 ? '+' : '−') + P.fmt(Math.abs(gv), 3) + '% · 100 笔后约 ' + mul(Math.exp(gv));
        tip.style.left = PA.clamp(cx, 118, Math.max(118, r.width - 118)) + 'px';
      }
      function leave() {
        var line = chartWrap.querySelector('#kc-x'), dot = chartWrap.querySelector('#kc-dot'), tip = chartWrap.querySelector('.curve-tip');
        if (tip) tip.style.display = 'none';
        if (line) line.setAttribute('visibility', 'hidden');
        if (dot) dot.setAttribute('visibility', 'hidden');
      }
      chartWrap.addEventListener('mousemove', move);
      chartWrap.addEventListener('touchstart', move, { passive: true });
      chartWrap.addEventListener('touchmove', move, { passive: true });
      chartWrap.addEventListener('mouseleave', leave);
      chartWrap.addEventListener('touchend', leave);
    }

    build();
  });
})();
