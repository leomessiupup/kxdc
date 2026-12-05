/* K线道场 — 模拟交易: 选品种 → 交易台 (逐根回放 + 下单) → 本局复盘 */
(function () {
  var PA = window.PA, h = PA.h, UI = PA.ui, S = PA.store, M = PA.market;
  var live = null;      // 正在进行的这一局: { meta, bars, E, off, len, start, seed, tag, counts }

  var REASON = { stop: '止损', target: '止盈', manual: '手动平仓', end: '收盘平仓' };
  var TYPE = { stop: '突破单', limit: '限价单', market: '市价' };
  var CTX = { with: '顺势', against: '逆势', flat: '震荡中' };
  PA.simNames = { REASON: REASON, TYPE: TYPE, CTX: CTX };

  function fmt(x) { return PA.fmtPrice(x, live ? live.meta.digits : 2); }
  function rCls(r) { return r > 0.004 ? 'pos' : r < -0.004 ? 'neg' : ''; }

  /* ---------- 开一局 ---------- */
  function begin(id, resume) {
    return M.load(id, resume && resume.seed ? { seed: resume.seed } : null).then(function (d) {
      var meta = d.meta, all = d.bars, off, len, start;
      if (all.length < 120) throw new Error('这份数据太短了，至少需要 120 根K线');
      if (resume) { off = resume.off; len = resume.len; start = resume.start; }
      else if (meta.session) {
        // 日内: 随机抽一个完整的交易日, 把前一天放在左边当背景
        var days = PA.ta.days(all), ok = [];
        for (var i = 1; i < days.length; i++) if (days[i].e - days[i].s >= 60 && days[i - 1].e - days[i - 1].s >= 30) ok.push(i);
        if (!ok.length) throw new Error('没有找到完整的交易日');
        var k = PA.pick(ok);
        off = days[k - 1].s; start = days[k].s - off; len = days[k].e - off;
      } else {
        var N = Math.min(S.get('segLen'), all.length - 40), ctx = Math.min(150, all.length - N);
        var s0 = ctx + Math.floor(Math.random() * (all.length - N - ctx + 1));
        off = s0 - ctx; start = ctx; len = ctx + N;
      }
      var bars = all.slice(off, off + len);
      if (bars.length < len) throw new Error('数据和存档对不上了');
      var E = PA.sim.create({ bars: bars, start: start, end: len, tick: meta.tick, equity: S.get('equity'), riskPct: S.get('riskPct') });
      if (resume && resume.snap) E.restore(resume.snap);
      live = { meta: meta, bars: bars, E: E, off: off, len: len, start: start, seed: meta.seed || null, tag: '', counts: PA.ta.counts(bars) };
      persist();
    });
  }
  function persist() {
    if (!live) return;
    S.setCur({ ds: live.meta.id, seed: live.seed, off: live.off, len: live.len, start: live.start, snap: live.E.snapshot() });
  }

  function dateOf(t) { var d = new Date(t * 60000); return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate(); }

  function finishSession() {
    var E = live.E, st = E.st, meta = live.meta;
    var round = function (x, k) { var m = Math.pow(10, k); return Math.round(x * m) / m; };
    var id = 's' + Date.now().toString(36);
    var trades = st.trades.map(function (t) {
      return { side: t.side, type: t.type, tag: t.tag, ctx: t.ctx, iEntry: t.iEntry, iExit: t.iExit, entry: t.entry, exit: t.exit, stop0: t.stop0, target0: t.target0,
        r: round(t.r, 3), pnl: round(t.pnl, 1), reason: t.reason, mfe: round(t.mfe, 2), mae: round(t.mae, 2), sid: id, at: Date.now() };
    });
    var rec = {
      id: id, at: Date.now(), ds: meta.id, name: meta.name, tf: meta.tf, seed: live.seed, off: live.off, len: live.len, start: live.start,
      from: meta.syn ? '' : dateOf(live.bars[live.start].t), to: meta.syn ? '' : dateOf(live.bars[live.len - 1].t),
      equity0: st.equity0, equity1: round(st.equity, 1), sumR: round(trades.reduce(function (a, t) { return a + t.r; }, 0), 3), trades: trades
    };
    S.addSession(rec);
    live = null;
    UI.go('sim/review/' + rec.id);
  }

  /* ---------- 选择页 ---------- */
  function setup(view) {
    var page = h('div', { class: 'page wide' });
    page.appendChild(h('h1', { class: 'title', text: '模拟交易' }));
    page.appendChild(h('p', { class: 'sub', text: '逐根回放真实历史行情：右边的K线你看不到，像实盘一样判断、下单、设止损。每笔交易的风险固定为 1R，用 R 来衡量结果。' }));

    var cur = S.cur();
    if (cur && M.meta(cur.ds)) {
      var m0 = M.meta(cur.ds), done = cur.snap ? cur.snap.n - cur.start : 0, total = cur.len - cur.start;
      page.appendChild(h('div', { class: 'card pad row mt16 wrap' },
        h('div', { class: 'grow' }, h('b', { text: '有一局没走完：' + m0.name + ' · ' + M.tfLabel(m0.tf) }), h('div', { class: 'small muted', text: '已走 ' + done + ' / ' + total + ' 根' })),
        h('button', { class: 'btn', onclick: function () { S.setCur(null); live = null; UI.go('sim'); } }, '放弃'),
        h('button', { class: 'btn pri', id: 'resume', onclick: function () { UI.go('sim/run'); } }, '继续')));
    }

    var sel = S.get('simDs') || 'es5';
    var groupsEl = h('div');
    page.appendChild(groupsEl);
    var launchText = h('div', { class: 'grow small muted' });
    var lenSeg = h('div');
    var startBtn = h('button', { class: 'btn pri big', id: 'start' }, '开始');
    page.appendChild(h('div', { class: 'card launch' }, launchText, lenSeg, startBtn));

    function describe() {
      var meta = M.meta(sel) || M.SYN;
      PA.clear(lenSeg);
      if (meta.session) launchText.textContent = meta.name + ' · ' + M.tfLabel(meta.tf) + '：随机抽一个交易日，前一天作为背景，走完当天的全部K线（收盘自动平仓）。';
      else {
        launchText.textContent = meta.name + ' · ' + M.tfLabel(meta.tf) + '：随机抽一段，先给 150 根作为背景，再逐根走完。';
        lenSeg.appendChild(UI.seg([[80, '80 根'], [120, '120 根'], [200, '200 根']], S.get('segLen'), function (v) { S.set('segLen', v); }));
      }
    }
    function dsCard(meta, user) {
      var info = M.tfLabel(meta.tf) + (meta.n ? ' · ' + meta.n + ' 根' : '') + (meta.from ? ' · ' + meta.from.slice(0, 7) + ' 起' : '');
      if (meta.syn) info = '无限生成 · 按市场周期合成';
      var b = h('button', { class: 'ds' + (meta.id === sel ? ' on' : ''), 'data-ds': meta.id, onclick: function () {
        sel = meta.id; S.set('simDs', sel);
        Array.prototype.forEach.call(groupsEl.querySelectorAll('.ds'), function (x) { x.classList.toggle('on', x.getAttribute('data-ds') === sel); });
        describe();
      } }, h('b', { text: meta.name }), h('span', { text: info }));
      if (user) b.appendChild(h('span', { class: 'del', title: '删除', onclick: function (e) {
        e.stopPropagation();
        UI.confirm('删除这份数据？', meta.name + ' 将从本机移除。', '删除', function () { M.removeUserSet(meta.id).then(function () { if (sel === meta.id) { sel = 'es5'; S.set('simDs', sel); } UI.go('sim'); }); });
      } }, PA.icon('trash', 15)));
      return b;
    }
    function renderGroups(userList) {
      PA.clear(groupsEl);
      var groups = [], map = {};
      M.index.forEach(function (m) { if (!map[m.group]) { map[m.group] = []; groups.push(m.group); } map[m.group].push(m); });
      groups.forEach(function (g) {
        groupsEl.appendChild(h('div', { class: 'ds-group' }, h('h4', { text: g }), h('div', { class: 'ds-grid' }, map[g].map(function (m) { return dsCard(m); }))));
      });
      groupsEl.appendChild(h('div', { class: 'ds-group' }, h('h4', { text: '合成行情（不需要数据，随时可练）' }), h('div', { class: 'ds-grid' }, dsCard(M.SYN))));
      var file = h('input', { type: 'file', accept: '.csv,.txt,text/csv', style: 'display:none', onchange: function () {
        var f = file.files[0];
        if (!f) return;
        var rd = new FileReader();
        rd.onload = function () {
          try {
            var set = M.parseCSV(String(rd.result), f.name.replace(/\.[^.]+$/, ''));
            M.addUserSet(set).then(function () { S.set('simDs', set.meta.id); UI.toast('已导入 ' + set.bars.length + ' 根K线', 'good'); UI.go('sim'); });
          } catch (e) { UI.toast(e.message, 'bad', 4000); }
        };
        rd.readAsText(f);
      } });
      groupsEl.appendChild(h('div', { class: 'ds-group' },
        h('h4', { text: '我导入的数据' }),
        h('div', { class: 'ds-grid' }, (userList || []).map(function (x) { return dsCard(x.meta, true); }),
          h('button', { class: 'ds', id: 'import-csv', onclick: function () { file.click(); } }, h('b', null, '＋ 导入 CSV'), h('span', { text: '需要 时间、开、高、低、收 五列' }))), file));
    }
    if (!M.meta(sel)) sel = M.index.length ? M.index[0].id : 'syn';
    renderGroups([]);
    M.userSets().then(function (list) { if (!M.meta(sel)) sel = M.index.length ? M.index[0].id : 'syn'; renderGroups(list); describe(); });
    describe();

    startBtn.onclick = function () {
      startBtn.disabled = true; startBtn.textContent = '载入中…';
      live = null;
      begin(sel).then(function () { UI.go('sim/run'); }).catch(function (e) { startBtn.disabled = false; startBtn.textContent = '开始'; UI.toast(e.message, 'bad', 3500); });
    };

    // 最近几局
    var ses = S.sessions().slice(-5).reverse();
    if (ses.length) {
      page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '最近几局' }), h('button', { class: 'btn sm ghost', onclick: function () { UI.go('me'); } }, '全部统计')));
      page.appendChild(h('div', { class: 'card tbl-wrap' }, sessionTable(ses)));
    }
    page.appendChild(h('p', { class: 'note mt24', text: '键盘：空格或 → 走一根，B 突破买入，S 突破卖出，C 平仓，X 撤单，P 自动播放。撮合规则：只有开高低收，约定阳线按 开→低→高→收、阴线按 开→高→低→收 的顺序走；跳空越过的价位按开盘价成交。' }));
    view.appendChild(page);
  }

  function sessionTable(list) {
    return h('table', { class: 'tbl' },
      h('tr', null, h('th', { text: '品种' }), h('th', { text: '行情日期' }), h('th', { text: '笔数' }), h('th', { text: '胜率' }), h('th', { text: '结果' }), h('th', { text: '' })),
      list.map(function (s) {
        var st = PA.sim.stats(s.trades);
        return h('tr', null,
          h('td', null, s.name, ' ', h('span', { class: 'muted tiny', text: M.tfLabel(s.tf) })),
          h('td', { text: s.from ? (s.from === s.to ? s.from : s.from + ' ~ ' + s.to.slice(5)) : '合成' }),
          h('td', { text: String(st.n) }),
          h('td', { text: st.n ? PA.fmtPct(st.winRate) : '—' }),
          h('td', { class: rCls(s.sumR), text: PA.fmtR(s.sumR) }),
          h('td', null, h('button', { class: 'btn sm ghost', onclick: function () { UI.go('sim/review/' + s.id); } }, '复盘')));
      }));
  }
  PA.simSessionTable = sessionTable;

  /* ---------- 交易台 ---------- */
  function desk(view) {
    if (!live) {
      var cur = S.cur();
      if (!cur) return UI.go('sim');
      view.appendChild(h('div', { class: 'empty', text: '载入中…' }));
      begin(cur.ds, cur).then(function () { UI.go('sim/run'); }).catch(function (e) { S.setCur(null); UI.toast(e.message, 'bad'); UI.go('sim'); });
      return;
    }
    var L = live, E = L.E, st = E.st, meta = L.meta, tick = meta.tick;
    var timer = null, speed = 700;

    var elProg = h('b', { class: 'num' }), elEq = h('b', { class: 'num' }), elR = h('b', { class: 'num' });
    var host = h('div', { class: 'k-host' });
    var side = h('div', { class: 'desk-side' });
    var ticket = h('div', { class: 'ticket' });
    var logEl = h('div', { class: 'tradelog' });
    var playBtn = h('button', { class: 'btn', id: 'play', title: '自动播放 (P)', onclick: togglePlay }, PA.icon('play', 16));
    var nextBtn = h('button', { class: 'btn pri', id: 'next', onclick: doStep }, '下一根', h('kbd', { text: '空格' }));

    function tgl(key, label) {
      var b = h('button', { class: 'tgl' + (S.get(key) ? ' on' : ''), text: label, onclick: function () {
        S.set(key, !S.get(key)); b.classList.toggle('on', S.get(key)); applyToggles();
      } });
      return b;
    }
    var tools = h('div', { class: 'desk-tools' }, h('span', { class: 'tiny muted', style: 'align-self:center;margin-right:4px', text: '图上显示' }), tgl('showEma', '均线'), meta.session ? tgl('showNums', '序号') : null, tgl('showCounts', 'H/L 计数'));

    var deskEl = h('div', { class: 'desk' },
      h('div', { class: 'desk-top' },
        h('button', { class: 'iconbtn', 'aria-label': '退出', title: '暂时离开（进度会保留）', onclick: function () { stopPlay(); UI.go('sim'); } }, PA.icon('back', 22)),
        h('div', { class: 'desk-name' }, meta.name, h('small', { text: M.tfLabel(meta.tf) })),
        h('div', { class: 'desk-stats' },
          h('div', null, h('span', { text: '进度' }), elProg),
          h('div', null, h('span', { text: '权益' }), elEq),
          h('div', null, h('span', { text: '本局' }), elR)),
        h('button', { class: 'btn sm', id: 'finish', onclick: function () {
          UI.confirm('结束这一局？', '未平仓的头寸会按当前价平掉，然后进入复盘。', '结束并复盘', function () { stopPlay(); E.finish(); finishSession(); });
        } }, '结束')),
      h('div', { class: 'desk-body' },
        h('div', { class: 'desk-chart' }, host),
        side));
    side.appendChild(h('div', { class: 'replay' }, nextBtn, playBtn,
      UI.seg([[1200, '慢'], [700, '中'], [300, '快']], speed, function (v) { speed = v; if (timer) { stopPlay(); togglePlay(); } })));
    side.appendChild(tools);
    side.appendChild(ticket);
    side.appendChild(logEl);
    side.appendChild(h('div', { class: 'hint-keys', html: '<span class="kbd">空格</span> 下一根　<span class="kbd">B</span> 突破买入　<span class="kbd">S</span> 突破卖出<br><span class="kbd">C</span> 平仓　<span class="kbd">X</span> 撤单　<span class="kbd">P</span> 自动播放　滚轮缩放 · 拖动平移 · 双击复位' }));
    view.appendChild(deskEl);

    var chart = UI.track(PA.chart(host, {
      mode: 'full', digits: meta.digits, tick: tick, session: meta.session, tf: meta.tf,
      hideDate: !!meta.syn || S.get('hideDate'), barW: window.innerWidth < 700 ? 6 : 9
    }));
    chart.setData(L.bars, st.n);
    chart.on.lineDrag = function (id, price, done) {
      if (!done) return;
      var ch = {};
      ch[id === 'entry' ? 'price' : id] = price;
      var r = E.modify(ch);
      if (!r.ok) UI.toast(r.msg, 'bad');
      persist(); refresh();
    };
    function applyToggles() {
      chart.setOpt('showEma', S.get('showEma'));
      chart.setOpt('showNums', S.get('showNums'));
      chart.setCounts(S.get('showCounts') ? L.counts : null);
    }
    applyToggles();

    /* 默认的入场价 / 止损 / 目标 */
    function plan(sideName, type) {
      var sig = L.bars[st.n - 1], last = sig.c, long = sideName === 'long';
      var a = E.avg[st.n - 1] || (sig.h - sig.l) || tick * 4;
      var price, stop;
      if (type === 'stop') price = long ? sig.h + tick : sig.l - tick;
      else if (type === 'limit') { price = long ? Math.min(sig.l, last - tick) : Math.max(sig.h, last + tick); }
      else price = last;
      var mode = S.get('stopMode');
      if (mode === 'bar') {
        if (type === 'limit') stop = long ? price - (sig.h - sig.l) - tick : price + (sig.h - sig.l) + tick;
        else stop = long ? sig.l - tick : sig.h + tick;
      } else {
        var d = a * (mode === 'atr2' ? 2 : 1);
        stop = long ? price - d : price + d;
      }
      if (Math.abs(price - stop) < tick * 2) stop = long ? price - tick * 2 : price + tick * 2;
      price = PA.roundTo(price, tick); stop = PA.roundTo(stop, tick);
      var risk = Math.abs(price - stop), k = S.get('target');
      var target = k ? PA.roundTo(long ? price + risk * k : price - risk * k, tick) : null;
      return { side: sideName, type: type, price: price, stop: stop, target: target, risk: risk };
    }
    function order(sideName, type) {
      if (st.done) return;
      var p = plan(sideName, type);
      var r = E.place({ side: sideName, type: type, price: p.price, stop: p.stop, target: p.target, tag: L.tag, oneBar: S.get('oneBar') });
      if (!r.ok) { UI.toast(r.msg, 'bad'); return; }
      L.tag = '';
      handle(r.events || []);
      if (type !== 'market') UI.toast((sideName === 'long' ? '买入' : '卖出') + TYPE[type] + '已挂出 ' + fmt(p.price));
      persist(); refresh();
    }

    function eqRow(entry, stop, target) {
      var risk = Math.abs(entry - stop), rew = target == null ? null : Math.abs(target - entry);
      return h('div', { class: 'eq-box' },
        h('div', { class: 'row' }, h('span', { text: '风险' }), h('b', { text: fmt(risk) + ' 点 = 1R' })),
        h('div', { class: 'row' }, h('span', { text: '回报' }), h('b', { text: rew == null ? '未设目标' : fmt(rew) + ' 点 = ' + (rew / risk).toFixed(1) + 'R' })),
        rew == null ? null : h('div', { class: 'row' }, h('span', { text: '保本胜率' }), h('b', { text: Math.round(risk / (risk + rew) * 100) + '%' })));
    }
    function kv(label, value) { return h('div', null, label, h('b', { text: value })); }

    function renderTicket() {
      PA.clear(ticket);
      if (st.done) return;
      if (st.pos) {
        var p = st.pos, r = E.openR();
        ticket.appendChild(h('div', { class: 'pos-box ' + p.side },
          h('div', { class: 'row' }, h('span', { class: 'small muted grow', text: '持仓 · ' + (p.side === 'long' ? '多' : '空') + ' · ' + TYPE[p.type] + (p.tag ? ' · ' + p.tag : '') }), h('span', { class: 'tiny muted', text: CTX[p.ctx] })),
          h('div', { class: 'big ' + rCls(r), id: 'open-r', text: PA.fmtR(r) }),
          h('div', { class: 'kv' }, kv('入场', fmt(p.entry)), kv('止损', fmt(p.stop)), kv('目标', p.target == null ? '—' : fmt(p.target))),
          h('div', { class: 'ticket-grid mt12' },
            h('button', { class: 'btn pri', id: 'close', onclick: closePos }, '市价平仓', h('kbd', { text: 'C' })),
            h('button', { class: 'btn', id: 'be', onclick: function () {
              var res = E.modify({ stop: p.entry });
              UI.toast(res.ok ? '止损已移到入场价' : '现在还不能保本：' + res.msg, res.ok ? '' : 'bad'); persist(); refresh();
            } }, '止损移到保本')),
          h('div', { class: 't-label' }, '目标（也可以直接拖动图上的线）'),
          h('div', { class: 't-opts' }, [1, 2, 3, 0].map(function (k) {
            return h('button', { class: 'chip', text: k ? k + 'R' : '不设', onclick: function () {
              var unit = p.riskAmt / p.qty, t = k ? PA.roundTo(p.side === 'long' ? p.entry + unit * k : p.entry - unit * k, tick) : null;
              var res = E.modify({ target: t });
              if (!res.ok) UI.toast(res.msg, 'bad');
              persist(); refresh();
            } });
          }))));
        return;
      }
      if (st.pend) {
        var o = st.pend;
        ticket.appendChild(h('div', { class: 'pos-box ' + o.side },
          h('div', { class: 'row' }, h('b', { class: 'grow', text: '挂单 · ' + (o.side === 'long' ? '买入' : '卖出') + TYPE[o.type] }), o.tag ? h('span', { class: 'chip', text: o.tag }) : null),
          h('div', { class: 'kv' }, kv('入场', fmt(o.price)), kv('止损', fmt(o.stop)), kv('目标', o.target == null ? '—' : fmt(o.target))),
          eqRow(o.price, o.stop, o.target),
          h('div', { class: 'row mt12' },
            h('button', { class: 'btn grow', id: 'cancel', onclick: cancel }, '撤单', h('kbd', { text: 'X' }))),
          h('p', { class: 'tiny muted mt8', text: (o.oneBar ? '下一根K线没有成交会自动撤单。' : '') + '拖动图上的线可以调整入场价、止损和目标。' })));
        return;
      }
      var pl = plan('long', 'stop'), ps = plan('short', 'stop');
      ticket.appendChild(h('div', { class: 'ticket-grid' },
        h('button', { class: 'btn buy', id: 'buy-stop', onclick: function () { order('long', 'stop'); } }, '突破买入', h('kbd', { text: 'B' })),
        h('button', { class: 'btn sell', id: 'sell-stop', onclick: function () { order('short', 'stop'); } }, '突破卖出', h('kbd', { text: 'S' })),
        h('button', { class: 'btn buy soft', id: 'buy-limit', onclick: function () { order('long', 'limit'); } }, '限价买入'),
        h('button', { class: 'btn sell soft', id: 'sell-limit', onclick: function () { order('short', 'limit'); } }, '限价卖出'),
        h('button', { class: 'btn buy soft', id: 'buy-mkt', onclick: function () { order('long', 'market'); } }, '市价买入'),
        h('button', { class: 'btn sell soft', id: 'sell-mkt', onclick: function () { order('short', 'market'); } }, '市价卖出')));
      ticket.appendChild(h('div', { class: 'eq-box' },
        h('div', { class: 'row' }, h('span', { class: 'up', text: '突破买入 ' + fmt(pl.price) }), h('span', { class: 'muted', text: '止损 ' + fmt(pl.stop) + ' · 风险 ' + fmt(pl.risk) })),
        h('div', { class: 'row' }, h('span', { class: 'down', text: '突破卖出 ' + fmt(ps.price) }), h('span', { class: 'muted', text: '止损 ' + fmt(ps.stop) + ' · 风险 ' + fmt(ps.risk) }))));
      ticket.appendChild(h('div', { class: 't-label' }, '止损放在'));
      ticket.appendChild(chips([['bar', '信号K线外 1 跳'], ['atr1', '1 倍波幅'], ['atr2', '2 倍波幅']], S.get('stopMode'), function (v) { S.set('stopMode', v); renderTicket(); }));
      ticket.appendChild(h('div', { class: 't-label' }, '目标'));
      ticket.appendChild(chips([[1, '1R'], [2, '2R'], [3, '3R'], [0, '不设']], S.get('target'), function (v) { S.set('target', v); renderTicket(); }));
      ticket.appendChild(h('div', { class: 't-label' }, h('span', { text: '这笔交易的形态（可选，方便日后统计）' })));
      ticket.appendChild(chips(PA.course.TAGS.map(function (t) { return [t, t]; }), L.tag, function (v) { L.tag = L.tag === v ? '' : v; renderTicket(); }));
    }
    function chips(items, value, onPick) {
      return h('div', { class: 't-opts' }, items.map(function (it) {
        return h('button', { class: 'chip' + (it[0] === value ? ' on' : ''), text: it[1], onclick: function () { onPick(it[0]); } });
      }));
    }

    function syncLines() {
      var lines = [], p = st.pos, o = st.pend;
      if (p) {
        lines.push({ id: 'pos', price: p.entry, kind: 'pos', label: (p.side === 'long' ? '多 ' : '空 ') + PA.fmtR(E.openR()) });
        lines.push({ id: 'stop', price: p.stop, kind: 'stop', label: '止损', drag: true });
        if (p.target != null) lines.push({ id: 'target', price: p.target, kind: 'target', label: '目标 ' + (Math.abs(p.target - p.entry) / (p.riskAmt / p.qty)).toFixed(1) + 'R', drag: true });
      } else if (o) {
        lines.push({ id: 'entry', price: o.price, kind: 'entry', label: (o.side === 'long' ? '买入' : '卖出') + TYPE[o.type], drag: true });
        lines.push({ id: 'stop', price: o.stop, kind: 'stop', label: '止损', drag: true });
        if (o.target != null) lines.push({ id: 'target', price: o.target, kind: 'target', label: '目标 ' + (Math.abs(o.target - o.price) / Math.abs(o.price - o.stop)).toFixed(1) + 'R', drag: true });
      }
      chart.setLines(lines);
    }
    function renderLog() {
      PA.clear(logEl);
      if (!st.trades.length) return;
      logEl.appendChild(h('div', { class: 't-label' }, '本局交易'));
      st.trades.slice().reverse().forEach(function (t, i) {
        logEl.appendChild(h('div', { class: 'tl' },
          h('span', { text: '#' + (st.trades.length - i) + ' ' + (t.side === 'long' ? '多' : '空') + (t.tag ? ' · ' + t.tag : '') + ' · ' + REASON[t.reason] }),
          h('b', { class: rCls(t.r), text: PA.fmtR(t.r) })));
      });
    }
    function refresh() {
      var sum = st.trades.reduce(function (a, t) { return a + t.r; }, 0);
      elProg.textContent = (st.n - st.start) + ' / ' + (st.end - st.start);
      elEq.textContent = PA.fmtMoney(st.equity);
      elR.textContent = PA.fmtR(sum); elR.className = 'num ' + rCls(sum);
      chart.setN(st.n);
      chart.setTrades(st.trades);
      syncLines(); renderTicket(); renderLog();
      nextBtn.disabled = st.done;
    }

    function handle(events) {
      var ended = false;
      events.forEach(function (e) {
        if (e.type === 'fill') { UI.toast((e.side === 'long' ? '买入' : '卖出') + '成交 @ ' + fmt(e.price)); stopPlay(); }
        else if (e.type === 'exit') { var t = e.trade; UI.toast(REASON[t.reason] + ' ' + PA.fmtR(t.r), t.r > 0 ? 'good' : t.r < 0 ? 'bad' : '', 2600); stopPlay(); }
        else if (e.type === 'expired') UI.toast('挂单没有成交，已自动撤销');
        else if (e.type === 'end') ended = true;
      });
      if (ended) { stopPlay(); setTimeout(function () { if (live === L) finishSession(); }, 700); }
    }
    function doStep() {
      if (st.done) return;
      var ev = E.step();
      handle(ev); persist(); refresh();
    }
    function closePos() { if (!st.pos) return; handle(E.close()); persist(); refresh(); }
    function cancel() { if (E.cancel()) { UI.toast('已撤单'); persist(); refresh(); } }
    function togglePlay() {
      if (timer) return stopPlay();
      if (st.done) return;
      timer = setInterval(doStep, speed);
      PA.clear(playBtn).appendChild(PA.icon('pause', 16)); playBtn.classList.add('pri');
    }
    function stopPlay() {
      if (!timer) return;
      clearInterval(timer); timer = null;
      PA.clear(playBtn).appendChild(PA.icon('play', 16)); playBtn.classList.remove('pri');
    }

    function onKey(e) {
      if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return;
      if (document.querySelector('.modal-bg')) return;
      var k = e.key.toLowerCase();
      if (k === ' ' || k === 'arrowright') { e.preventDefault(); doStep(); }
      else if (k === 'b') { if (!st.pos && !st.pend) order('long', 'stop'); }
      else if (k === 's') { if (!st.pos && !st.pend) order('short', 'stop'); }
      else if (k === 'c') closePos();
      else if (k === 'x') cancel();
      else if (k === 'p') togglePlay();
    }
    document.addEventListener('keydown', onKey);
    UI.onLeave(function () { stopPlay(); document.removeEventListener('keydown', onKey); });

    refresh();
    PA.simLive = { step: doStep, order: order, chart: chart, engine: E };    // 给自动化测试用
  }

  /* ---------- 本局复盘 ---------- */
  function insights(trades, bars) {
    var out = [], st = PA.sim.stats(trades);
    if (!st.n) return ['这一局没有下单。观望本身没有错，但练习的目的是积累样本——下一局不妨把你看到的形态都试一试。'];
    if (st.wins && st.losses) {
      var be = st.avgLoss / (st.avgLoss + st.avgWin);
      out.push('平均盈利 ' + st.avgWin.toFixed(2) + 'R，平均亏损 ' + st.avgLoss.toFixed(2) + 'R，对应的保本胜率是 ' + Math.round(be * 100) + '%；你这一局的胜率是 ' + PA.fmtPct(st.winRate) + '，' + (st.winRate > be ? '交易者方程为正。' : '还没有覆盖住亏损。'));
    }
    var w = trades.filter(function (t) { return t.ctx === 'with'; }), a = trades.filter(function (t) { return t.ctx === 'against'; });
    var sum = function (l) { return l.reduce(function (x, t) { return x + t.r; }, 0); };
    if (w.length || a.length) out.push('顺势 ' + w.length + ' 笔，合计 ' + PA.fmtR(sum(w)) + '；逆势 ' + a.length + ' 笔，合计 ' + PA.fmtR(sum(a)) + '。' + (a.length > w.length ? '逆势单比顺势单还多——想想「始终入场方向」。' : ''));
    var gave = trades.filter(function (t) { return t.reason === 'stop' && t.mfe >= 1; }).length;
    if (gave) out.push('有 ' + gave + ' 笔交易曾经浮盈超过 1R，最后却以止损收场。可以考虑在 1R 处了结一部分，或者在出现新的摆动点后上移止损。');
    var early = 0;
    trades.forEach(function (t) {
      if (t.reason !== 'manual' || t.target0 == null || t.r <= 0) return;
      var L = t.side === 'long';
      for (var i = t.iExit + 1; i < bars.length; i++) {
        var b = bars[i];
        if (L ? b.l <= t.stop0 : b.h >= t.stop0) return;
        if (L ? b.h >= t.target0 : b.l <= t.target0) { early++; return; }
      }
    });
    if (early) out.push('有 ' + early + ' 笔盈利单被你提前手动平掉，而之后价格其实到达了原定目标。波段交易的利润来自拿得住。');
    if (st.worstStreak >= 3) out.push('最长连续亏损 ' + st.worstStreak + ' 笔。连亏之后最容易报复性交易，注意节奏。');
    if (st.n >= 12 && bars.length < 200) out.push('这一局做了 ' + st.n + ' 笔，偏多了。好机会其实不多，试试只做最有把握的那几个。');
    return out;
  }

  function statTiles(st) {
    var tile = function (k, v, s, cls) { return h('div', { class: 'card tile' }, h('div', { class: 'k', text: k }), h('div', { class: 'v ' + (cls || ''), text: v }), s ? h('div', { class: 's', text: s }) : null); };
    return h('div', { class: 'tiles' },
      tile('合计', PA.fmtR(st.sumR), st.n + ' 笔交易', rCls(st.sumR)),
      tile('胜率', st.n ? PA.fmtPct(st.winRate) : '—', st.n ? st.wins + ' 胜 ' + st.losses + ' 负' : ''),
      tile('每笔期望', st.n ? PA.fmtR(st.avgR) : '—', '平均每笔的结果', st.n ? rCls(st.avgR) : ''),
      tile('盈亏比', st.wins && st.losses ? (st.avgWin / st.avgLoss).toFixed(2) : '—', st.n ? '最大回撤 ' + st.maxDD.toFixed(1) + 'R' : ''));
  }
  PA.simStatTiles = statTiles;

  function tradeTable(trades, digits, onPick) {
    return h('table', { class: 'tbl' },
      h('tr', null, h('th', { text: '#' }), h('th', { text: '方向' }), h('th', { text: '形态' }), h('th', { text: '背景' }), h('th', { text: '入场' }), h('th', { text: '出场' }), h('th', { text: '原因' }), h('th', { text: '持有' }), h('th', { text: '结果' })),
      trades.map(function (t, i) {
        var tr = h('tr', { style: onPick ? 'cursor:pointer' : '' },
          h('td', { text: String(i + 1) }),
          h('td', { class: t.side === 'long' ? 'up' : 'down', text: (t.side === 'long' ? '多' : '空') + ' · ' + TYPE[t.type] }),
          h('td', { text: t.tag || '—' }), h('td', { text: CTX[t.ctx] || '—' }),
          h('td', { text: PA.fmtPrice(t.entry, digits) }), h('td', { text: PA.fmtPrice(t.exit, digits) }),
          h('td', { text: REASON[t.reason] }), h('td', { text: (t.iExit - t.iEntry + 1) + ' 根' }),
          h('td', { class: rCls(t.r) }, h('b', { text: PA.fmtR(t.r) })));
        if (onPick) tr.addEventListener('click', function () { onPick(t); });
        return tr;
      }));
  }

  function review(id, view) {
    var ses = S.sessions().filter(function (s) { return s.id === id; })[0];
    if (!ses) return UI.go('sim');
    var page = h('div', { class: 'page wide' }, UI.topbar('本局复盘', 'sim'));
    var st = PA.sim.stats(ses.trades);
    page.appendChild(h('h1', { class: 'title', text: ses.name + ' · ' + M.tfLabel(ses.tf) }));
    page.appendChild(h('p', { class: 'sub', text: (ses.from ? '这段行情是 ' + (ses.from === ses.to ? ses.from : ses.from + ' 至 ' + ses.to) : '合成行情') + ' · 权益 ' + PA.fmtMoney(ses.equity0) + ' → ' + PA.fmtMoney(ses.equity1) }));
    page.appendChild(h('div', { class: 'mt16' }, statTiles(st)));

    var host = h('div', { class: 'k-host' });
    var show = { ema: true, nums: false, counts: true };
    function rtgl(key, label) {
      var b = h('button', { class: 'tgl' + (show[key] ? ' on' : ''), text: label, onclick: function () { show[key] = !show[key]; b.classList.toggle('on', show[key]); applyShow(); } });
      return b;
    }
    function applyShow() {
      if (!chart) return;
      chart.setOpt('showEma', show.ema); chart.setOpt('showNums', show.nums);
      chart.setCounts(show.counts ? PA.ta.counts(bars) : null);
    }
    var chartBox = h('div', { class: 'review-chart mt16' }, host, h('div', { class: 'desk-tools', style: 'top:28px' }, rtgl('ema', '均线'), rtgl('nums', '序号'), rtgl('counts', 'H/L 计数')));
    page.appendChild(chartBox);
    var chart = null, bars = null;
    var note = h('div');
    page.appendChild(note);

    M.load(ses.ds, ses.seed ? { seed: ses.seed } : null).then(function (d) {
      bars = d.bars.slice(ses.off, ses.off + ses.len);
      if (bars.length < ses.len) throw new Error('行情数据已经更新或被删除，无法还原这一局的图表');
      chart = UI.track(PA.chart(host, { mode: 'full', digits: d.meta.digits, tick: d.meta.tick, session: d.meta.session, tf: d.meta.tf, hideDate: !!d.meta.syn, barW: window.innerWidth < 700 ? 5 : 8 }));
      chart.setData(bars, bars.length);
      applyShow();
      chart.setTrades(ses.trades);
      insights(ses.trades, bars).forEach(function (t) { note.appendChild(h('div', { class: 'insight', text: t })); });
    }).catch(function (e) {
      PA.clear(chartBox).appendChild(h('div', { class: 'empty', text: e.message }));
      insights(ses.trades, []).forEach(function (t) { note.appendChild(h('div', { class: 'insight', text: t })); });
    });

    if (ses.trades.length) {
      page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '交易明细' }), h('span', { class: 'tiny muted', text: '点一行，图表跳到那笔交易' })));
      page.appendChild(h('div', { class: 'card tbl-wrap' }, tradeTable(ses.trades, (M.meta(ses.ds) || {}).digits, function (t) {
        if (chart) { chart.scrollTo(t.iExit + 12); chartBox.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      })));
    }
    page.appendChild(h('div', { class: 'lesson-cta' },
      h('button', { class: 'btn pri big', id: 'again', onclick: function () {
        live = null;
        begin(ses.ds).then(function () { UI.go('sim/run'); }).catch(function (e) { UI.toast(e.message, 'bad'); UI.go('sim'); });
      } }, '同一品种再来一局'),
      h('button', { class: 'btn big', onclick: function () { UI.go('sim'); } }, '换个品种'),
      h('button', { class: 'btn big', onclick: function () { UI.go('me'); } }, '看总体统计')));
    view.appendChild(page);
  }

  UI.route('sim', function (args, view) {
    if (args[0] === 'run') return desk(view);
    if (args[0] === 'review') return review(args[1], view);
    setup(view);
  }, { focus: function (parts) { return parts[1] === 'run'; } });
})();
