/* K线道场 — 复习: 术语和错题的间隔重复 (1、2、4、7、15、30、60 天), 外加术语表 */
(function () {
  var PA = window.PA, h = PA.h, UI = PA.ui, S = PA.store, C = PA.course;

  /* 存档里的 key → 卡片内容。课程改版后对不上的 key 返回 null。 */
  function resolve(key) {
    var m = /^([tq]):([^:]+):(\d+)$/.exec(key);
    if (!m) return null;
    var u = C.unit(m[2]), i = +m[3];
    if (!u) return null;
    if (m[1] === 't') { var t = (u.terms || [])[i]; return t ? { key: key, kind: 't', unit: u, en: t[0], zh: t[1], def: t[2] } : null; }
    var q = (u.quiz || [])[i];
    return q ? { key: key, kind: 'q', unit: u, q: q } : null;
  }

  UI.route('review', function (args, view) {
    if (args[0] === 'terms') return glossary(view);
    if (args[0] === 'go') return session(view, args[1] === 'all');
    var page = h('div', { class: 'page' });
    var due = S.srsDue().map(resolve).filter(Boolean), total = S.srsCount();
    page.appendChild(h('h1', { class: 'title', text: '复习' }));
    page.appendChild(h('p', { class: 'sub', text: '读过的术语和做错的题会自动排进来，按 1、2、4、7、15、30、60 天的间隔重复出现，直到真正记住。' }));
    var nT = due.filter(function (d) { return d.kind === 't'; }).length;
    page.appendChild(h('div', { class: 'card pad mt16', style: 'text-align:center;padding:30px 20px' },
      h('div', { class: 'muted small', text: '今天到期' }),
      h('div', { style: 'font-size:54px;font-weight:700;line-height:1.15;font-variant-numeric:tabular-nums', id: 'due-n', text: String(due.length) }),
      h('div', { class: 'muted small', text: due.length ? '术语 ' + nT + ' 张 · 错题 ' + (due.length - nT) + ' 道' : total ? '今天的都复习完了，明天再来' : '先去读一课，术语会自动加入这里' }),
      h('div', { class: 'row mt24', style: 'justify-content:center;flex-wrap:wrap' },
        due.length ? h('button', { class: 'btn pri big', id: 'go', onclick: function () { UI.go('review/go'); } }, '开始复习') : null,
        !due.length && total ? h('button', { class: 'btn big', onclick: function () { UI.go('review/go/all'); } }, '提前随机复习 15 张') : null,
        !total ? h('button', { class: 'btn pri big', onclick: function () { UI.go('learn'); } }, '去学习') : null)));
    page.appendChild(h('div', { class: 'sec-h' }, h('h3', { text: '术语表' }), h('span', { class: 'tiny muted', text: '已收入 ' + total + ' 张卡片' })));
    page.appendChild(h('button', { class: 'card pad row', style: 'width:100%;text-align:left', id: 'to-terms', onclick: function () { UI.go('review/terms'); } },
      h('div', { class: 'grow' }, h('b', { text: '全部术语（中英对照）' }), h('div', { class: 'small muted', text: 'Brooks 和 ICT 各有一套自己的词汇。读原著、看原版课程时用得上。' })), PA.icon('next', 20)));
    view.appendChild(page);
  });

  function session(view, all) {
    var keys = S.srsDue();
    if (all && !keys.length) keys = PA.shuffle(Object.keys(S.state().srs)).slice(0, 15);
    var items = PA.shuffle(keys.map(resolve).filter(Boolean)).slice(0, 40);
    if (!items.length) return UI.go('review');
    var page = h('div', { class: 'page' });
    view.appendChild(page);
    var pos = 0, known = 0, n = items.length, flipped = false;

    function onKey(e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      var it = items[pos];
      if (!it) return;
      if (it.kind === 't') {
        if (!flipped && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); var f = page.querySelector('.flash'); if (f) f.click(); }
        else if (flipped && e.key >= '1' && e.key <= '3') { var g = page.querySelectorAll('.grade .btn')[+e.key - 1]; if (g) g.click(); }
      } else {
        var k = parseInt(e.key, 10);
        if (k >= 1 && k <= 4) { var b = page.querySelectorAll('.q-opt')[k - 1]; if (b && !b.disabled) b.click(); }
        else if (e.key === 'Enter' || e.key === ' ') { var nb = page.querySelector('#q-next'); if (nb) { e.preventDefault(); nb.click(); } }
      }
    }
    document.addEventListener('keydown', onKey);
    UI.onLeave(function () { document.removeEventListener('keydown', onKey); });

    function grade(it, g) {
      if (S.srsItem(it.key)) S.srsGrade(it.key, g);
      if (g === 2) known++;
      S.addXP(g === 2 ? 2 : 1, 'review');
      pos++; show();
    }
    function show() {
      PA.clear(page); flipped = false;
      if (pos >= n) return finish();
      var it = items[pos];
      page.appendChild(h('div', { class: 'q-top' },
        h('button', { class: 'iconbtn', 'aria-label': '退出复习', onclick: function () { UI.go('review'); } }, PA.icon('x', 20)),
        h('div', { class: 'bar' }, h('i', { style: 'width:' + (pos / n * 100) + '%' })),
        h('span', { class: 'q-count', text: (pos + 1) + ' / ' + n })));
      if (it.kind === 't') term(it); else question(it);
    }
    function term(it) {
      // 一半的卡片正面是英文, 一半是中文
      var enFirst = (pos + it.en.length) % 2 === 0;
      var card = h('div', { class: 'card flash', role: 'button', tabindex: '0' });
      var gradeEl = h('div');
      function paint() {
        PA.clear(card);
        if (!flipped) {
          card.appendChild(h('div', { class: 'en', text: enFirst ? '这个词是什么意思？' : '用自己的话说说它的含义' }));
          card.appendChild(h('div', { class: 'zh', text: enFirst ? it.en : it.zh }));
          card.appendChild(h('div', { class: 'hint', text: '先在心里回答，再点卡片看答案（空格）' }));
        } else {
          card.appendChild(h('div', { class: 'en', text: it.en }));
          card.appendChild(h('div', { class: 'zh', text: it.zh }));
          card.appendChild(h('div', { class: 'def', text: it.def }));
          card.appendChild(h('div', { class: 'hint', text: '出自《' + it.unit.t + '》' }));
        }
      }
      card.addEventListener('click', function () {
        if (flipped) return;
        flipped = true; paint();
        gradeEl.appendChild(h('div', { class: 'grade' },
          h('button', { class: 'btn', onclick: function () { grade(it, 0); } }, '忘了', h('small', { text: '明天再来 · 1' })),
          h('button', { class: 'btn', onclick: function () { grade(it, 1); } }, '模糊', h('small', { text: '明天再来 · 2' })),
          h('button', { class: 'btn pri', onclick: function () { grade(it, 2); } }, '记得', h('small', { text: '间隔拉长 · 3' }))));
      });
      paint();
      page.appendChild(card); page.appendChild(gradeEl);
    }
    function question(it) {
      var q = it.q, idx = PA.shuffle(q.o.map(function (_, i) { return i; }));
      page.appendChild(h('div', { class: 'lesson-kicker', text: '错题重做 · ' + it.unit.t }));
      page.appendChild(h('div', { class: 'q-text', text: q.q }));
      if (q.fig) page.appendChild(UI.figure(q.fig, 210));
      var opts = h('div', { class: 'q-opts' }), after = h('div');
      idx.forEach(function (oi, k) {
        var b = h('button', { class: 'q-opt', 'data-ok': oi === q.a ? '1' : '0', onclick: function () {
          var ok = oi === q.a;
          Array.prototype.forEach.call(opts.children, function (x) {
            x.disabled = true;
            x.classList.add(x.getAttribute('data-ok') === '1' ? 'right' : x === b ? 'wrong' : 'dim');
          });
          after.appendChild(h('div', { class: 'q-why' }, h('b', { text: ok ? '答对了。' : '还是错了，明天再见。' }), q.w));
          after.appendChild(h('div', { class: 'q-next' }, h('button', { class: 'btn pri big', id: 'q-next', onclick: function () { grade(it, ok ? 2 : 0); } }, '继续')));
        } }, h('span', { class: 'k', text: String(k + 1) }), h('span', { text: q.o[oi] }));
        opts.appendChild(b);
      });
      page.appendChild(opts); page.appendChild(after);
    }
    function finish() {
      UI.refreshNav();
      var left = S.srsDue().length;
      page.appendChild(h('div', { class: 'result' },
        h('h2', { text: '这一轮复习完了' }),
        h('div', { class: 'score', text: '共 ' + n + ' 张，记得 ' + known + ' 张' + (left ? ' · 还有 ' + left + ' 张到期' : '') }),
        h('div', { class: 'btns' },
          left ? h('button', { class: 'btn pri big', onclick: function () { UI.go('review/go'); } }, '继续复习') : null,
          h('button', { class: 'btn big', onclick: function () { UI.go('review'); } }, '完成'),
          h('button', { class: 'btn big', onclick: function () { UI.go('sim'); } }, '去模拟交易'))));
    }
    show();
  }

  function glossary(view) {
    var page = h('div', { class: 'page' }, UI.topbar('术语表', 'review'));
    var input = h('input', { type: 'search', placeholder: '搜索中文或英文，例如 H2、楔形、FVG、breakout', id: 'term-q',
      style: 'width:100%;padding:11px 14px;border-radius:12px;border:1px solid var(--line);background:var(--card);margin-top:6px' });
    var list = h('div');
    page.appendChild(input); page.appendChild(list);
    function paint() {
      var kw = input.value.trim().toLowerCase(), any = false;
      PA.clear(list);
      C.stages.forEach(function (st) {
        var rows = [];
        st.units.forEach(function (u) {
          (u.terms || []).forEach(function (t) {
            if (kw && (t[0] + ' ' + t[1] + ' ' + t[2]).toLowerCase().indexOf(kw) < 0) return;
            rows.push(h('div', { class: 'gloss-item' }, h('b', { text: t[1] }), h('span', { class: 'en', text: t[0] }),
              h('p', null, t[2], ' ', h('a', { href: '#/unit/' + u.id, class: 'tiny', style: 'color:var(--accent);white-space:nowrap', text: '《' + u.t + '》' }))));
          });
        });
        if (!rows.length) return;
        any = true;
        list.appendChild(h('div', { class: 'sec-h', style: 'margin-bottom:0' }, h('h3', { text: C.stageLabel(st) + ' · ' + st.title })));
        rows.forEach(function (r) { list.appendChild(r); });
      });
      if (!any) list.appendChild(h('div', { class: 'empty', text: '没有找到「' + input.value + '」' }));
    }
    input.addEventListener('input', paint);
    paint();
    view.appendChild(page);
  }
})();
