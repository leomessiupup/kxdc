/* K线道场 — 我的: 学习进度、交易统计、设置、备份 */
(function () {
  var PA = window.PA, h = PA.h, UI = PA.ui, S = PA.store, C = PA.course;
  var N = PA.simNames;

  function rCls(r) { return r > 0.004 ? 'pos' : r < -0.004 ? 'neg' : ''; }

  /* ---------- 累计 R 曲线 (单一序列: 一条 2px 的线, 零轴, 十字线 + 提示) ---------- */
  function curve(trades) {
    var box = h('div', { class: 'card pad' });
    if (trades.length < 2) {
      box.appendChild(h('div', { class: 'empty', text: '完成至少两笔模拟交易后，这里会画出你的累计 R 曲线。' }));
      return box;
    }
    var wrap = h('div', { class: 'curve', id: 'curve' });
    box.appendChild(wrap);
    var cum = [0];
    trades.forEach(function (t) { cum.push(cum[cum.length - 1] + t.r); });
    var lo = Math.min.apply(null, cum), hi = Math.max.apply(null, cum);
    if (hi - lo < 2) { hi += 1; lo -= 1; }
    var pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
    var step = [1, 2, 5, 10, 20, 50, 100, 200, 500].filter(function (s) { return (hi - lo) / s <= 5; })[0] || 1000;
    var geo = null;

    function paint() {
      var W = wrap.clientWidth, H = wrap.clientHeight;
      if (!W || !H) return;
      var pl = 8, pr = 58, pt = 12, pb = 22, pw = W - pl - pr, ph = H - pt - pb, n = cum.length - 1;
      var X = function (i) { return pl + pw * i / n; }, Y = function (v) { return pt + ph * (hi - v) / (hi - lo); };
      geo = { X: X, Y: Y, pl: pl, pw: pw, n: n };
      var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="累计 R 曲线">';
      for (var v = Math.ceil(lo / step) * step; v <= hi; v += step) {
        var y = Math.round(Y(v)) + 0.5, zero = Math.abs(v) < 1e-9;
        s += '<line x1="' + pl + '" x2="' + (pl + pw) + '" y1="' + y + '" y2="' + y + '" stroke="var(' + (zero ? '--faint' : '--line') + ')" stroke-width="1"' + (zero ? '' : ' stroke-dasharray="2 4"') + '/>';
        s += '<text x="' + (pl + pw + 8) + '" y="' + (y + 4) + '" font-size="11" fill="var(--mute)">' + (v > 0 ? '+' : '') + v + 'R</text>';
      }
      var d = cum.map(function (c, i) { return (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(c).toFixed(1); }).join(' ');
      s += '<path d="' + d + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
      s += '<circle cx="' + X(n).toFixed(1) + '" cy="' + Y(cum[n]).toFixed(1) + '" r="4" fill="var(--accent)" stroke="var(--card)" stroke-width="2"/>';
      s += '<text x="' + pl + '" y="' + (H - 6) + '" font-size="11" fill="var(--mute)">第 1 笔</text>';
      s += '<text x="' + (pl + pw) + '" y="' + (H - 6) + '" font-size="11" fill="var(--mute)" text-anchor="end">第 ' + n + ' 笔</text>';
      s += '<line id="cv-x" y1="' + pt + '" y2="' + (pt + ph) + '" stroke="var(--faint)" stroke-width="1" visibility="hidden"/>';
      s += '<circle id="cv-dot" r="4.5" fill="var(--accent)" stroke="var(--card)" stroke-width="2" visibility="hidden"/>';
      s += '</svg>';
      wrap.innerHTML = s;
      tip = h('div', { class: 'curve-tip', style: 'display:none' });
      wrap.appendChild(tip);
    }
    var tip = null;
    function move(e) {
      if (!geo) return;
      var r = wrap.getBoundingClientRect(), x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
      var i = PA.clamp(Math.round((x - geo.pl) / geo.pw * geo.n), 1, geo.n), t = trades[i - 1];
      var cx = geo.X(i), line = wrap.querySelector('#cv-x'), dot = wrap.querySelector('#cv-dot');
      line.setAttribute('x1', cx); line.setAttribute('x2', cx); line.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', cx); dot.setAttribute('cy', geo.Y(cum[i])); dot.setAttribute('visibility', 'visible');
      tip.style.display = '';
      tip.innerHTML = '第 ' + i + ' 笔 · ' + (t.side === 'long' ? '多' : '空') + (t.tag ? ' · ' + PA.esc(t.tag) : '') + '<br><b>' + PA.fmtR(t.r) + '</b>　累计 ' + PA.fmtR(cum[i]);
      tip.style.left = PA.clamp(cx, 80, r.width - 80) + 'px';
    }
    function leave() {
      if (!tip) return;
      tip.style.display = 'none';
      var line = wrap.querySelector('#cv-x'), dot = wrap.querySelector('#cv-dot');
      if (line) line.setAttribute('visibility', 'hidden');
      if (dot) dot.setAttribute('visibility', 'hidden');
    }
    wrap.addEventListener('mousemove', move);
    wrap.addEventListener('touchstart', move, { passive: true });
    wrap.addEventListener('touchmove', move, { passive: true });
    wrap.addEventListener('mouseleave', leave);
    wrap.addEventListener('touchend', leave);
    setTimeout(paint, 0);
    if (window.ResizeObserver) { var ro = new ResizeObserver(paint); ro.observe(wrap); UI.onLeave(function () { ro.disconnect(); }); }
    return box;
  }

  function groupTable(title, trades, field, names) {
    var g = PA.sim.groupStats(trades, field).sort(function (a, b) { return b.stats.n - a.stats.n; });
    return h('table', { class: 'tbl' },
      h('tr', null, h('th', { text: title }), h('th', { text: '笔数' }), h('th', { text: '胜率' }), h('th', { text: '平均' }), h('th', { text: '合计' })),
      g.map(function (x) {
        return h('tr', null,
          h('td', { text: (names && names[x.key]) || x.key || '未标注' }),
          h('td', { text: String(x.stats.n) }), h('td', { text: PA.fmtPct(x.stats.winRate) }),
          h('td', { class: rCls(x.stats.avgR), text: PA.fmtR(x.stats.avgR) }),
          h('td', { class: rCls(x.stats.sumR) }, h('b', { text: PA.fmtR(x.stats.sumR) })));
      }));
  }

  UI.groupTable = groupTable;

  /* ---------- 设置里的小控件 ---------- */
  function row(title, desc, control) {
    return h('div', { class: 'set-row' }, h('div', { class: 'grow', style: 'min-width:180px' }, h('b', { text: title }), desc ? h('small', { text: desc }) : null), control);
  }
  function sw(key) {
    var b = h('button', { class: 'switch' + (S.get(key) ? ' on' : ''), role: 'switch', 'aria-checked': String(!!S.get(key)), 'data-set': key, onclick: function () {
      S.set(key, !S.get(key)); b.classList.toggle('on', S.get(key)); b.setAttribute('aria-checked', String(!!S.get(key)));
    } });
    return b;
  }
  function num(key, min, max, step) {
    var el = h('input', { type: 'number', min: String(min), max: String(max), step: String(step), value: String(S.get(key)), 'data-set': key });
    el.addEventListener('change', function () {
      var v = parseFloat(el.value);
      if (isNaN(v)) v = S.get(key);
      v = PA.clamp(v, min, max); el.value = String(v); S.set(key, v);
    });
    return el;
  }
  function download(name, text, type) {
    var a = h('a', { href: URL.createObjectURL(new Blob([text], { type: type || 'application/json' })), download: name });
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); document.body.removeChild(a); }, 500);
  }

  UI.route('me', function (args, view) {
    var page = h('div', { class: 'page wide' });
    var rank = S.rank(), streak = S.streak(), today = S.todayLog();
    var units = C.all(), read = 0, stars = 0;
    units.forEach(function (u) { var p = S.unit(u.id); if (p && p.read) read++; if (p) stars += p.stars || 0; });
    var trades = S.allTrades(), st = PA.sim.stats(trades);

    page.appendChild(h('h1', { class: 'title', text: '我的' }));
    page.appendChild(h('div', { class: 'card pad mt16' },
      h('div', { class: 'row wrap' },
        h('div', { class: 'grow' },
          h('div', { class: 'small muted', text: '当前段位' }),
          h('div', { style: 'font-family:var(--serif);font-weight:900;font-size:24px;line-height:1.3', text: rank.title }),
          h('div', { class: 'small muted', text: rank.next ? '经验 ' + rank.xp + ' · 距离「' + rank.nextTitle + '」还差 ' + (rank.next - rank.xp) : '经验 ' + rank.xp })),
        h('div', { class: 'row', style: 'gap:6px;color:var(--accent)' }, PA.icon('flame', 20), h('b', { text: '连续 ' + streak + ' 天' }))),
      rank.next ? h('div', { class: 'bar mt12' }, h('i', { style: 'width:' + Math.round((rank.xp - rank.base) / (rank.next - rank.base) * 100) + '%' })) : null,
      h('div', { class: 'small muted mt12', text: '今天：经验 +' + today.xp + ' · 测验 ' + (today.quiz || 0) + ' 题 · 训练 ' + (today.drill || 0) + ' 题 · 交易 ' + (today.trades || 0) + ' 笔 · 复习 ' + (today.review || 0) + ' 张' })));

    /* 学习进度 */
    page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '学习进度' }), h('span', { class: 'tiny muted', text: '已读 ' + read + ' / ' + units.length + ' 课 · ' + stars + ' / ' + units.length * 3 + ' 星' })));
    page.appendChild(h('div', { class: 'card', style: 'padding:6px 16px' }, C.TRACKS.map(function (tk) {
      return [h('div', { class: 'tiny muted', style: 'padding:12px 0 2px;font-weight:700;letter-spacing:.04em', text: tk.name + ' · ' + tk.by })].concat(C.stagesOf(tk.id).map(function (sg) {
        var r = 0, s3 = 0;
        sg.units.forEach(function (u) { var p = S.unit(u.id); if (p && p.read) r++; if (p) s3 += p.stars || 0; });
        return h('div', { class: 'row', style: 'padding:10px 0;border-bottom:1px solid var(--line)' },
          h('div', { style: 'width:150px;flex:none;font-weight:600;font-size:14px', text: '第' + sg.no + '阶段 ' + sg.title }),
          h('div', { class: 'bar grow' }, h('i', { style: 'width:' + Math.round(r / sg.units.length * 100) + '%' })),
          h('span', { class: 'tiny muted num', style: 'width:92px;text-align:right;flex:none', text: r + '/' + sg.units.length + ' 课 · ' + s3 + ' 星' }));
      }));
    })));

    /* 模拟交易 */
    page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '模拟交易成绩' }), h('span', { class: 'tiny muted', text: S.sessions().length + ' 局 · ' + st.n + ' 笔' })));
    if (!st.n) {
      page.appendChild(h('div', { class: 'card pad row wrap' }, h('div', { class: 'grow muted', text: '还没有交易记录。去模拟交易台走一局，这里会按形态、顺逆势帮你统计。' }),
        h('button', { class: 'btn pri', onclick: function () { UI.go('sim'); } }, '去模拟')));
    } else {
      page.appendChild(PA.simStatTiles(st));
      page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '累计 R 曲线' }), h('span', { class: 'tiny muted', text: '每笔交易的风险记为 1R' })));
      page.appendChild(curve(trades));
      page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '哪种形态在赚钱' }), h('span', { class: 'tiny muted', text: '下单时贴的标签' })));
      page.appendChild(h('div', { class: 'card tbl-wrap' }, groupTable('形态', trades, 'tag')));
      page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '顺势还是逆势' }), h('span', { class: 'tiny muted', text: '入场时均线的方向' })));
      page.appendChild(h('div', { class: 'card tbl-wrap' }, groupTable('背景', trades, 'ctx', N.CTX)));
      page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '方向与出场方式' })));
      page.appendChild(h('div', { class: 'card tbl-wrap' }, groupTable('方向', trades, 'side', { long: '做多', short: '做空' })));
      page.appendChild(h('div', { class: 'card tbl-wrap mt12' }, groupTable('出场', trades, 'reason', N.REASON)));
      page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '最近的对局' }), h('span', { class: 'tiny muted', text: '点「复盘」回看当时的图' })));
      page.appendChild(h('div', { class: 'card tbl-wrap' }, PA.simSessionTable(S.sessions().slice(-12).reverse())));
    }

    /* 交易日志 */
    var jn = S.journal(), jc = jn.filter(function (t) { return t.status === 'closed' && isFinite(t.r); }), js = PA.sim.stats(jc);
    page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '交易日志' }), h('span', { class: 'tiny muted', text: jn.length ? jc.length + ' 笔已平仓 · ' + (jn.length - jc.length) + ' 笔持仓中' : '实盘或模拟盘手动记的每一笔' })));
    page.appendChild(h('div', { class: 'card pad row wrap', id: 'me-journal' },
      h('div', { class: 'grow', style: 'min-width:200px' }, jc.length
        ? [h('b', { class: js.sumR > 0.004 ? 'pos' : js.sumR < -0.004 ? 'neg' : '', text: '合计 ' + PA.fmtR(js.sumR) }), h('span', { class: 'muted', text: '　胜率 ' + PA.fmtPct(js.winRate) + ' · 每笔 ' + PA.fmtR(js.avgR) })]
        : h('span', { class: 'muted', text: '入场前记计划，出场后记结果，按形态和是否遵守计划统计。' })),
      h('button', { class: 'btn pri', onclick: function () { UI.go('journal'); } }, '打开日志')));

    /* 设置 */
    page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '设置' })));
    page.appendChild(h('div', { class: 'card', id: 'settings' },
      row('外观', '「纸面」是浅色，「夜盘」是深色', UI.seg([['auto', '跟随系统'], ['light', '纸面'], ['dark', '夜盘']], S.get('theme'), function (v) { S.set('theme', v); UI.applyTheme(); })),
      row('K线颜色', 'Brooks 的图是绿涨红跌；A 股习惯红涨绿跌', UI.seg([['green', '绿涨红跌'], ['red', '红涨绿跌']], S.get('upColor'), function (v) { S.set('upColor', v); UI.applyTheme(); })),
      row('模拟账户初始资金', '每开一局都从这个数字开始', num('equity', 1000, 100000000, 1000)),
      row('每笔风险（%）', '每笔交易最多亏掉账户的百分之几，也就是 1R。建议 0.5 ~ 2', num('riskPct', 0.1, 10, 0.1)),
      row('默认目标', '下单时自动带上的止盈位置', UI.seg([[1, '1R'], [2, '2R'], [3, '3R'], [0, '不设']], S.get('target'), function (v) { S.set('target', v); })),
      row('默认止损', '止损放在信号K线另一端，或者按近期平均波幅', UI.seg([['bar', '信号K线'], ['atr1', '1 倍波幅'], ['atr2', '2 倍波幅']], S.get('stopMode'), function (v) { S.set('stopMode', v); })),
      row('挂单只等一根K线', '下一根没有成交就自动撤单（Brooks 的突破单做法）', sw('oneBar')),
      row('回放时隐藏日期', '避免凭记忆交易，结束后揭晓', sw('hideDate')),
      row('连续行情每局的长度', '外汇、加密货币、日线这类没有日内收盘的数据', UI.seg([[80, '80 根'], [120, '120 根'], [200, '200 根']], S.get('segLen'), function (v) { S.set('segLen', v); }))));

    /* 数据 */
    var file = h('input', { type: 'file', accept: '.json,application/json', style: 'display:none', onchange: function () {
      var f = file.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        UI.confirm('用备份覆盖现在的进度？', '当前的学习进度和交易记录会被备份文件里的内容替换。', '恢复', function () {
          try { S.importJSON(String(rd.result)); UI.applyTheme(); UI.toast('已恢复', 'good'); UI.go('me'); }
          catch (e) { UI.toast(e.message || '文件读不了', 'bad', 3500); }
        });
      };
      rd.readAsText(f);
    } });
    page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '数据' })));
    page.appendChild(h('div', { class: 'card' },
      row('备份', '所有进度只保存在这台电脑的这个浏览器里。换浏览器或清理缓存前，先导出一份', h('div', { class: 'row' },
        h('button', { class: 'btn sm', id: 'export', onclick: function () { download('K线道场-备份-' + PA.today() + '.json', S.exportJSON()); UI.toast('备份已下载'); } }, PA.icon('download', 15), '导出'),
        h('button', { class: 'btn sm', onclick: function () { file.click(); } }, PA.icon('upload', 15), '恢复'), file)),
      row('导出交易记录', '全部模拟交易，CSV 格式，可以用表格软件打开', h('button', { class: 'btn sm', disabled: !st.n, onclick: function () {
        var rows = [['时间', '方向', '类型', '形态', '背景', '入场', '出场', '初始止损', '目标', '结果R', '盈亏', '出场原因', '最大浮盈R', '最大浮亏R']];
        trades.forEach(function (t) {
          rows.push([new Date(t.at).toLocaleString('zh-CN'), t.side === 'long' ? '多' : '空', N.TYPE[t.type] || t.type, t.tag || '', N.CTX[t.ctx] || '', t.entry, t.exit, t.stop0, t.target0 == null ? '' : t.target0, t.r, t.pnl, N.REASON[t.reason] || t.reason, t.mfe, t.mae]);
        });
        download('K线道场-交易记录-' + PA.today() + '.csv', '﻿' + rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(','); }).join('\n'), 'text/csv');
      } }, PA.icon('download', 15), '导出 CSV')),
      row('导入自己的行情', '在「模拟」页最下面，可以导入 TradingView、通达信等导出的 CSV', h('button', { class: 'btn sm', onclick: function () { UI.go('sim'); } }, '去导入')),
      row('清空全部进度', '学习进度、复习卡片、交易记录全部删除，不能撤销', h('button', { class: 'btn sm', id: 'reset', style: 'color:var(--red)', onclick: function () {
        UI.confirm('清空全部进度？', '学习进度、复习卡片和所有交易记录都会被删除，而且无法恢复。建议先导出备份。', '全部清空', function () { S.reset(); UI.applyTheme(); UI.toast('已清空'); UI.go('me'); });
      } }, PA.icon('trash', 15), '清空'))));

    page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '关于' })));
    page.appendChild(h('div', { class: 'card pad prose', html: PA.rich(
      '**K线道场** 是一个帮助自学 Al Brooks 价格行为方法和 ICT / SMC 概念的练习工具：先读课文，再做专项训练，然后在真实历史行情上逐根回放、模拟交易，下单前用「仓位」页算清楚该开多少。\n\n' +
      '- 课程内容是按 Brooks 公开著作与课程的体系，用自己的话整理的学习笔记，**不是官方教材**，也不能替代原著。想系统学习，请阅读他的《Trading Price Action》三部曲和 Brooks Trading Course。\n' +
      '- 「ICT / SMC」课程线是对 Inner Circle Trader 公开教学和交易社区常用概念的学习整理，同样**不是官方教材**。其中关于「机构」「算法」的说法无法验证，请把它当作一套描述价格的词汇，用自己的统计来检验。\n' +
      '- 「威科夫」课程线依据 Richard D. Wyckoff 的方法和后人的整理写成，「交易体系」课程线是各流派通用的统计与纪律常识，都是学习笔记。\n' +
      '- 「仓位」页里的合约规格、保证金比例和手续费是常见取值，会随交易所和经纪商调整，**下单前以实际为准**。\n' +
      '- 模拟撮合只使用开高低收四个价格，没有滑点、手续费和流动性的影响，成绩会比实盘**乐观**。\n' +
      '- 内置行情是公开的历史数据，仅用于练习；本工具不提供任何实时行情。\n' +
      '- 这里的一切都**不构成投资建议**。交易有风险，绝大多数日内交易者是亏损的。') }));
    page.appendChild(h('p', { class: 'note mt16', style: 'text-align:center', text: 'K线道场 · 离线可用 · 数据只保存在本机' }));
    view.appendChild(page);
  });
})();
