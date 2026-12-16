/* K线道场 — 交易日志: 入场前记计划, 出场后记结果, 按形态和「是否按计划」统计
 * 数据只存在本机 (和其他存档一起备份)。结果用 R 记: 价格盈亏 ÷ 初始止损距离, 不含手续费。 */
(function () {
  var PA = window.PA, h = PA.h, UI = PA.ui, S = PA.store, P = PA.pos, C = PA.course;

  function num(v) { var x = parseFloat(String(v == null ? '' : v).replace(/[,，\s]/g, '')); return isFinite(x) ? x : NaN; }
  function px(x) { return x == null || !isFinite(x) ? '—' : String(Math.round(x * 1e8) / 1e8); }
  function day(ts) { var d = new Date(ts); return (d.getMonth() + 1) + '月' + d.getDate() + '日'; }
  function rCls(r) { return r > 0.004 ? 'pos' : r < -0.004 ? 'neg' : ''; }
  function sideChip(side) { return h('span', { class: 'side ' + side, text: side === 'long' ? '做多' : '做空' }); }
  function planRR(t) { return t.target != null && isFinite(t.target) ? P.tradeR(t.entry, t.stop, t.target) : NaN; }

  /* 「仓位」页把算好的一单交给这里 */
  var draft = null;
  UI.journalDraft = function (d) { draft = d; UI.go('journal/new'); };

  UI.route('journal', function (args, view) {
    var page = h('div', { class: 'page wide' });
    view.appendChild(page);
    var formOpen = args[0] === 'new', closing = null;
    var form = formOpen && draft ? draft : {};
    draft = null;

    function field(label, hint, control, cls) {
      var target = control.querySelector ? control.querySelector('input,textarea') : null;
      return h('div', { class: 'field' + (cls ? ' ' + cls : '') }, h('label', { for: target && target.id ? target.id : null }, h('span', { text: label }), hint ? h('span', { class: 'hint', text: hint }) : null), control);
    }
    function input(id, value, ph, numeric) {
      return h('div', { class: 'inp' }, h('input', { type: 'text', inputmode: numeric ? 'decimal' : null, autocomplete: 'off', id: id, value: value == null || (typeof value === 'number' && !isFinite(value)) ? '' : String(value), placeholder: ph || '' }));
    }
    function val(id) { var el = page.querySelector('#' + id); return el ? el.value.trim() : ''; }

    /* ---------- 新增一笔 ---------- */
    function buildForm() {
      var card = h('div', { class: 'card pad mt16', id: 'j-form' });
      var tag = form.tag || '';
      var sideEl = h('span', { class: 'hint', id: 'j-side' });
      function paintSide() {
        var e = num(val('j-entry')), s = num(val('j-stop')), t = num(val('j-target'));
        if (!(isFinite(e) && isFinite(s)) || e === s) { sideEl.textContent = '止损在入场价下方 = 做多'; return; }
        var rr = isFinite(t) ? P.tradeR(e, s, t) : NaN;
        sideEl.textContent = (s < e ? '做多' : '做空') + (isFinite(rr) ? ' · 盈亏比 ' + P.fmt(rr, 2) : '');
      }
      var tagRow = h('div', { class: 'chips', id: 'j-tags' });
      function paintTags() {
        PA.clear(tagRow);
        C.TAGS.forEach(function (t) {
          tagRow.appendChild(h('button', { class: 'chip' + (t === tag ? ' on' : ''), 'data-tag': t, text: t, onclick: function () { tag = tag === t ? '' : t; paintTags(); } }));
        });
      }
      var note = h('textarea', { id: 'j-note', rows: '2', placeholder: '为什么做这一笔？背景、信号、打算怎么管理' });
      note.value = form.note || '';
      card.appendChild(h('div', { class: 'fields' },
        field('品种', null, input('j-name', form.name, '例如 BTCUSDT、螺纹钢、EURUSD'), 'full'),
        field('入场价', null, input('j-entry', form.entry, '', true)),
        field('止损价', null, input('j-stop', form.stop, '', true)),
        field('目标价', '可不填', input('j-target', form.target, '', true)),
        field('数量', form.unit || '可不填', input('j-qty', form.qty, '', true)),
        h('div', { class: 'field full' }, h('div', { class: 'j-side' }, h('span', { class: 'f-label', style: 'margin:0 10px 0 0', text: '方向' }), sideEl))));
      card.appendChild(h('div', { class: 'f-label mt16' }, h('span', { text: '形态' }), h('span', { class: 'hint', text: '统计时按它分组' })));
      card.appendChild(tagRow);
      card.appendChild(h('div', { class: 'field mt16' }, h('label', { for: 'j-note' }, h('span', { text: '入场理由' }), h('span', { class: 'hint', text: '入场前写，别等出了结果再补' })), h('div', { class: 'inp' }, note)));
      card.appendChild(h('div', { class: 'row mt16', style: 'justify-content:flex-end' },
        h('button', { class: 'btn', id: 'j-cancel', onclick: function () { formOpen = false; form = {}; build(); } }, '取消'),
        h('button', { class: 'btn pri', id: 'j-save', onclick: function () {
          var name = val('j-name'), e = num(val('j-entry')), s = num(val('j-stop')), t = num(val('j-target')), q = num(val('j-qty'));
          if (!name) return UI.toast('填一下品种');
          if (!(e > 0) || !(s > 0)) return UI.toast('入场价和止损价要填数字');
          if (e === s) return UI.toast('止损价不能等于入场价');
          if (isFinite(t) && (t - e) * (e - s) <= 0) return UI.toast('目标价应该在入场价的另一边');
          S.journalAdd({ name: name.slice(0, 40), entry: e, stop: s, target: isFinite(t) ? t : null, qty: q > 0 ? q : null, unit: form.unit || '', tag: tag, note: note.value.trim().slice(0, 500) });
          formOpen = false; form = {};
          UI.toast('已记入日志。平仓后回来填出场价');
          build();
        } }, '记入日志')));
      paintTags();
      setTimeout(paintSide, 0);
      card.addEventListener('input', paintSide);
      return card;
    }

    /* ---------- 持仓中的一笔 ---------- */
    function openCard(t) {
      var rr = planRR(t);
      var card = h('div', { class: 'card pad j-card', 'data-id': t.id });
      card.appendChild(h('div', { class: 'row wrap' },
        h('b', { class: 'j-name', text: t.name }), sideChip(t.side), t.tag ? h('span', { class: 'chip', text: t.tag }) : null,
        h('span', { class: 'tiny muted grow', style: 'text-align:right', text: day(t.at) })));
      card.appendChild(h('div', { class: 'j-nums' },
        h('span', null, '入场 ', h('b', { text: px(t.entry) })),
        h('span', null, '止损 ', h('b', { text: px(t.stop) })),
        t.target != null ? h('span', null, '目标 ', h('b', { text: px(t.target) })) : null,
        t.qty ? h('span', null, '数量 ', h('b', { text: px(t.qty) + (t.unit ? ' ' + t.unit : '') })) : null,
        isFinite(rr) ? h('span', null, '盈亏比 ', h('b', { text: P.fmt(rr, 2) })) : null));
      if (t.note) card.appendChild(h('p', { class: 'note mt8', text: t.note }));

      if (closing === t.id) {
        var plan = true;
        var exitEl = input('j-exit', '', '出场价', true);
        var review = input('j-review', '', '一句话复盘（可不填）');
        var rEl = h('span', { class: 'hint', id: 'j-exit-r' });
        var paintR = function () { var r = P.tradeR(t.entry, t.stop, num(val('j-exit'))); rEl.textContent = isFinite(r) ? '结果 ' + PA.fmtR(r) : ''; rEl.className = 'hint ' + (isFinite(r) ? rCls(r) : ''); };
        var fill = function (v) { exitEl.querySelector('input').value = px(v); paintR(); };
        exitEl.addEventListener('input', paintR);
        card.appendChild(h('div', { class: 'j-close' },
          h('div', { class: 'fields' },
            h('div', { class: 'field' }, h('label', { for: 'j-exit' }, h('span', { text: '出场价' }), rEl), exitEl,
              h('div', { class: 'chips mt8' },
                h('button', { class: 'chip', id: 'j-hit-stop', text: '打到止损', onclick: function () { fill(t.stop); } }),
                t.target != null ? h('button', { class: 'chip', id: 'j-hit-target', text: '到达目标', onclick: function () { fill(t.target); } }) : null,
                h('button', { class: 'chip', text: '保本', onclick: function () { fill(t.entry); } }))),
            h('div', { class: 'field' }, h('div', { class: 'f-label' }, h('span', { text: '执行' }), h('span', { class: 'hint', text: '和赚没赚钱分开评价' })),
              (function () { var s = UI.seg([['y', '按计划'], ['n', '计划外']], 'y', function (v) { plan = v === 'y'; }); s.id = 'j-plan'; return s; })())),
          h('div', { class: 'field mt12' }, h('label', { for: 'j-review' }, h('span', { text: '复盘' })), review),
          h('div', { class: 'row mt12', style: 'justify-content:flex-end' },
            h('button', { class: 'btn', onclick: function () { closing = null; build(); } }, '取消'),
            h('button', { class: 'btn pri', id: 'j-close-ok', onclick: function () {
              var ex = num(val('j-exit'));
              if (!(ex > 0)) return UI.toast('填一下出场价');
              var done = S.journalClose(t.id, ex, plan, val('j-review').slice(0, 300));
              closing = null;
              UI.toast('已平仓：' + PA.fmtR(done.r) + (done.plan ? '' : ' · 计划外'));
              build();
            } }, '确认平仓'))));
      } else {
        card.appendChild(h('div', { class: 'row mt12', style: 'justify-content:flex-end' },
          h('button', { class: 'btn sm ghost', 'data-del': t.id, onclick: function () { UI.confirm('删除这一笔？', t.name + ' · ' + (t.side === 'long' ? '做多' : '做空') + '。删除后无法恢复。', '删除', function () { S.journalRemove(t.id); build(); }); } }, '删除'),
          h('button', { class: 'btn sm pri', 'data-close': t.id, onclick: function () { closing = t.id; build(); } }, '平仓')));
      }
      return card;
    }

    /* ---------- 已平仓的表 ---------- */
    function closedTable(list) {
      return h('table', { class: 'tbl', id: 'j-closed' },
        h('tr', null, h('th', { text: '品种' }), h('th', { text: '日期' }), h('th', { text: '方向' }), h('th', { text: '形态' }), h('th', { text: '入场 → 出场' }), h('th', { text: '执行' }), h('th', { text: '结果' }), h('th', { text: '' })),
        list.map(function (t) {
          return h('tr', { 'data-id': t.id, title: [t.note, t.review].filter(Boolean).join(' ／ ') || null },
            h('td', null, h('b', { text: t.name })),
            h('td', { text: day(t.closedAt || t.at) }),
            h('td', { class: t.side === 'long' ? 'up' : 'down', text: t.side === 'long' ? '多' : '空' }),
            h('td', { text: t.tag || '—' }),
            h('td', { text: px(t.entry) + ' → ' + px(t.exit) }),
            h('td', { class: t.plan ? '' : 'neg', text: t.plan ? '按计划' : '计划外' }),
            h('td', { class: rCls(t.r) }, h('b', { text: PA.fmtR(t.r) })),
            h('td', null, h('button', { class: 'iconbtn sm', 'aria-label': '删除', onclick: function () { UI.confirm('删除这条记录？', t.name + ' ' + PA.fmtR(t.r) + '。删除后统计会跟着变。', '删除', function () { S.journalRemove(t.id); build(); }); } }, PA.icon('trash', 16))));
        }));
    }

    function exportCsv(list) {
      function txt(s) { s = String(s == null ? '' : s); return /^[=+\-@]/.test(s) ? "'" + s : s; }
      var rows = [['记录时间', '品种', '方向', '形态', '入场', '止损', '目标', '数量', '状态', '出场', '结果(R)', '执行', '入场理由', '复盘']];
      list.forEach(function (t) {
        rows.push([new Date(t.at).toLocaleString('zh-CN'), txt(t.name), t.side === 'long' ? '多' : '空', txt(t.tag), t.entry, t.stop, t.target == null ? '' : t.target, t.qty == null ? '' : t.qty,
          t.status === 'closed' ? '已平仓' : '持仓中', t.exit == null ? '' : t.exit, t.r == null ? '' : t.r, t.status === 'closed' ? (t.plan ? '按计划' : '计划外') : '', txt(t.note), txt(t.review)]);
      });
      var a = h('a', { href: URL.createObjectURL(new Blob(['﻿' + rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(','); }).join('\n')], { type: 'text/csv' })), download: 'K线道场-交易日志-' + PA.today() + '.csv' });
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); document.body.removeChild(a); }, 500);
    }

    /* ---------- 整页 ---------- */
    function build() {
      PA.clear(page);
      var all = S.journal();
      var open = all.filter(function (t) { return t.status !== 'closed'; }).reverse();
      var closed = all.filter(function (t) { return t.status === 'closed' && isFinite(t.r); }).sort(function (a, b) { return (a.closedAt || 0) - (b.closedAt || 0); });

      page.appendChild(h('div', { class: 'row wrap' },
        h('h1', { class: 'title grow', text: '交易日志' }),
        h('button', { class: 'btn sm', id: 'j-to-pos', onclick: function () { UI.go('pos'); } }, PA.icon('calc', 15), '仓位计算')));
      page.appendChild(h('p', { class: 'sub', text: '入场前记下计划，出场后记下结果。实盘、模拟盘都可以记。数据只保存在这台设备上。' }));

      if (formOpen) page.appendChild(buildForm());
      else page.appendChild(h('div', { class: 'row wrap mt16' },
        h('button', { class: 'btn pri', id: 'j-new', onclick: function () { formOpen = true; closing = null; build(); } }, '记一笔'),
        h('span', { class: 'note', text: '也可以在「仓位」页算完后直接记入，价格和数量会自动带过来。' })));

      page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '持仓中' }), h('span', { class: 'tiny muted', text: open.length + ' 笔' })));
      if (!open.length) page.appendChild(h('div', { class: 'card pad empty', id: 'j-empty', text: all.length ? '没有持仓中的交易。' : '还没有记录。下一笔交易入场之前，先在这里写下计划。' }));
      else page.appendChild(h('div', { class: 'j-list', id: 'j-open' }, open.map(openCard)));

      page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '统计' }), h('span', { class: 'tiny muted', text: closed.length + ' 笔已平仓 · 按 R 计，不含手续费' })));
      if (!closed.length) {
        page.appendChild(h('div', { class: 'card pad empty', text: '平仓第一笔之后，这里会按形态、按是否遵守计划帮你统计。' }));
      } else {
        var st = PA.sim.stats(closed);
        var stats = PA.simStatTiles(st); stats.id = 'j-stats';
        page.appendChild(stats);
        var m = P.winRateMargin(st.n, st.winRate);
        page.appendChild(h('p', { class: 'note mt12', id: 'j-sample', text: st.n < 10
          ? '样本只有 ' + st.n + ' 笔，还谈不上统计，先接着记。'
          : '样本 ' + st.n + ' 笔，胜率的误差范围约 ±' + Math.round(m * 100) + ' 个百分点。' + (st.n < 30 ? '现在的数字主要是运气，先别下结论。' : st.n < 100 ? '可以看出倾向，还不足以下结论。' : '') }));
        var tagged = closed.map(function (t) { return { r: t.r, tag: t.tag, side: t.side, plan: t.plan ? 'y' : 'n' }; });
        page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '按计划，还是计划外' }), h('span', { class: 'tiny muted', text: '先看执行，再看方法' })));
        page.appendChild(h('div', { class: 'card tbl-wrap', id: 'j-by-plan' }, UI.groupTable('执行', tagged, 'plan', { y: '按计划', n: '计划外' })));
        page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '哪种形态在赚钱' })));
        page.appendChild(h('div', { class: 'card tbl-wrap', id: 'j-by-tag' }, UI.groupTable('形态', tagged, 'tag')));
        page.appendChild(h('div', { class: 'card tbl-wrap mt12' }, UI.groupTable('方向', tagged, 'side', { long: '做多', short: '做空' })));
        page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '已平仓' }), h('span', { class: 'tiny muted', text: '最近的在前' })));
        page.appendChild(h('div', { class: 'card tbl-wrap' }, closedTable(closed.slice().reverse().slice(0, 200))));
      }
      if (all.length) page.appendChild(h('div', { class: 'row mt16', style: 'justify-content:flex-end' },
        h('button', { class: 'btn sm', id: 'j-export', onclick: function () { exportCsv(all); UI.toast('日志已导出'); } }, PA.icon('download', 15), '导出 CSV')));
    }
    build();
  }, { tab: 'pos' });
})();
