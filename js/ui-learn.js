/* K线道场 — 学习: 课程目录、课文、单元测验 */
(function () {
  var PA = window.PA, h = PA.h, UI = PA.ui, S = PA.store, C = PA.course;

  function nextUnit(track) {
    var all = C.all(track), i;
    for (i = 0; i < all.length; i++) { var u = S.unit(all[i].id); if (!u || !u.read) return { u: all[i], why: 'read' }; }
    for (i = 0; i < all.length; i++) { var p = S.unit(all[i].id); if (!p.stars) return { u: all[i], why: 'quiz' }; }
    for (i = 0; i < all.length; i++) if (S.unit(all[i].id).stars < 3) return { u: all[i], why: 'perfect' };
    return null;
  }

  /* ---------- 首页 ---------- */
  UI.route('learn', function (args, view) {
    var track = C.track(S.get('track'));
    var all = C.all(track.id);
    var read = all.filter(function (u) { var p = S.unit(u.id); return p && p.read; }).length;
    var rank = S.rank(), due = S.srsDue().length, nx = nextUnit(track.id);
    var page = h('div', { class: 'page' });

    page.appendChild(h('div', { class: 'hero' },
      h('div', { class: 'brand' }, 'K线道场', h('small', { text: '价格行为 · ICT / SMC · 威科夫 · 模拟训练 · 仓位与日志' })),
      h('div', { class: 'pulse' },
        h('div', null, h('b', { text: String(S.streak()) }), h('span', { text: '连续天数' })),
        h('div', null, h('b', { text: read + '/' + all.length }), h('span', { text: '已学单元' })),
        h('div', null, h('b', { text: String(rank.xp) }), h('span', { text: rank.title })))));

    page.appendChild(h('div', { class: 'tracks', id: 'tracks', role: 'tablist', 'aria-label': '课程线' }, C.TRACKS.map(function (t) {
      var us = C.all(t.id), done = us.filter(function (u) { var p = S.unit(u.id); return p && p.read; }).length;
      return h('button', { class: 'track' + (t.id === track.id ? ' on' : ''), role: 'tab', 'aria-selected': String(t.id === track.id), 'data-track': t.id, onclick: function () { if (t.id !== track.id) { S.set('track', t.id); UI.go('learn'); } } },
        h('b', { text: t.name }), h('span', { text: t.by + ' · ' + done + ' / ' + us.length + ' 课' }));
    })));
    page.appendChild(h('p', { class: 'note mt8', text: track.sub }));

    if (nx) {
      var label = nx.why === 'read' ? (read ? '继续学习' : '从这里开始') : nx.why === 'quiz' ? '还没做测验' : '冲击三星';
      page.appendChild(h('button', { class: 'continue', id: 'continue', onclick: function () { UI.go((nx.why === 'read' ? 'unit/' : 'quiz/') + nx.u.id); } },
        h('div', { class: 'grow' },
          h('div', { class: 'k', text: label + ' · ' + C.stageLabel(C.stage(nx.u.stage)) }),
          h('div', { class: 't', text: nx.u.t }),
          h('div', { class: 'd', text: nx.u.d })),
        h('div', { class: 'go' }, PA.icon('next', 22))));
    }
    page.appendChild(h('div', { class: 'quick' },
      h('button', { class: 'card', onclick: function () { UI.go('sim'); } }, h('b', { text: '模拟交易' }), h('span', { text: '逐根回放真实行情' })),
      h('button', { class: 'card', onclick: function () { UI.go('drills'); } }, h('b', { text: '识图训练' }), h('span', { text: '把定义练成直觉' })),
      h('button', { class: 'card', onclick: function () { UI.go('pos'); } }, h('b', { text: '仓位与日志' }), h('span', { text: '算清手数，记下每一笔' })),
      h('button', { class: 'card', onclick: function () { UI.go('review'); } }, h('b', { text: due ? due + ' 张待复习' : '复习' }), h('span', { text: '按记忆曲线回顾' }))));

    C.stagesOf(track.id).forEach(function (st) {
      var done = st.units.filter(function (u) { var p = S.unit(u.id); return p && p.stars; }).length;
      var sec = h('section', { class: 'stage' },
        h('div', { class: 'stage-h' },
          h('span', { class: 'stage-no', text: '第' + st.no + '阶段' }),
          h('span', { class: 'stage-t', text: st.title }),
          h('span', { class: 'stage-p', text: done + ' / ' + st.units.length })),
        h('div', { class: 'stage-s', text: st.sub }));
      st.units.forEach(function (u) {
        var p = S.unit(u.id);
        sec.appendChild(h('button', { class: 'u-row' + (p && p.read ? ' done' : ''), 'data-unit': u.id, onclick: function () { UI.go('unit/' + u.id); } },
          h('span', { class: 'u-no', text: String(u.no) }),
          h('span', { class: 'grow' }, h('div', { class: 'u-t', text: u.t }), h('div', { class: 'u-d', text: u.d })),
          p && p.stars ? UI.stars(p.stars) : h('span', { class: 'u-tag', text: p && p.read ? '待测验' : '' })));
      });
      page.appendChild(sec);
    });
    page.appendChild(h('p', { class: 'note mt32', text: '本应用是个人学习辅助工具，内容是对 Al Brooks 价格行为方法和 ICT / SMC 概念的学习整理，并非官方教材，也不构成任何投资建议。文中的百分比是经验性的估计。' }));
    view.appendChild(page);
  });

  /* ---------- 课文 ---------- */
  function card(c) {
    var sec = h('section', { class: 'sec' }, h('h3', { text: c.h }), h('div', { class: 'prose', html: PA.rich(c.p) }));
    if (c.fig) sec.appendChild(UI.figure(c.fig));
    if (c.figs) sec.appendChild(h('div', { class: 'figs' + (c.figs.length > 1 ? ' two' : '') + ' mt16' }, c.figs.map(function (f) { var el = UI.figure(f, f.hgt || 200); el.style.marginTop = '0'; return el; })));
    return sec;
  }
  UI.route('unit', function (args, view) {
    var u = C.unit(args[0]);
    if (!u) return UI.go('learn');
    var st = C.stage(u.stage), prog = S.unit(u.id);
    var page = h('div', { class: 'page' }, UI.topbar('', 'learn'));
    page.appendChild(h('header', { class: 'lesson-head' },
      h('div', { class: 'lesson-kicker', text: C.stageLabel(st) + ' · ' + st.title + ' · 第 ' + u.no + ' 课' }),
      h('h1', { class: 'lesson-title', text: u.t }),
      h('p', { class: 'lesson-desc', text: u.d })));
    u.cards.forEach(function (c) { page.appendChild(card(c)); });
    page.appendChild(h('div', { class: 'keys' }, h('h4', { text: '本课要点' }), h('ul', null, u.keys.map(function (k) { return h('li', { text: k }); }))));
    if (u.terms && u.terms.length) {
      page.appendChild(h('div', { class: 'gloss' }, h('div', { class: 'sec-h', style: 'margin-bottom:0' }, h('h3', { text: '本课术语' }), h('span', { class: 'tiny muted', text: '读完后自动加入复习' })),
        u.terms.map(function (t) { return h('div', { class: 'gloss-item' }, h('b', { text: t[1] }), h('span', { class: 'en', text: t[0] }), h('p', { text: t[2] })); })));
    }
    var nx = C.next(u.id);
    page.appendChild(h('div', { class: 'lesson-cta' },
      h('button', { class: 'btn pri big', id: 'to-quiz', onclick: function () { done(); UI.go('quiz/' + u.id); } }, (prog && prog.stars ? '再做一遍测验' : '读完了，做测验') + '（' + u.quiz.length + ' 题）'),
      nx ? h('button', { class: 'btn big', onclick: function () { done(); UI.go('unit/' + nx.id); } }, '下一课：' + nx.t) : null));
    view.appendChild(page);
    function done() {
      S.markRead(u.id);
      (u.terms || []).forEach(function (t, i) { S.srsAdd('t:' + u.id + ':' + i); });
    }
  }, { tab: 'learn', focus: true });

  /* ---------- 测验 ---------- */
  UI.route('quiz', function (args, view) {
    var u = C.unit(args[0]);
    if (!u) return UI.go('learn');
    var order = PA.shuffle(u.quiz.map(function (_, i) { return i; }));
    var pos = 0, right = 0, wrong = [];
    var page = h('div', { class: 'page' });
    view.appendChild(page);
    function keyHandler(e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      var n = parseInt(e.key, 10);
      if (n >= 1 && n <= 4) { var b = page.querySelectorAll('.q-opt')[n - 1]; if (b && !b.disabled) b.click(); }
      else if (e.key === 'Enter' || e.key === ' ') { var nb = page.querySelector('#q-next'); if (nb) { e.preventDefault(); nb.click(); } }
    }
    document.addEventListener('keydown', keyHandler);
    UI.onLeave(function () { document.removeEventListener('keydown', keyHandler); });

    function show() {
      PA.clear(page);
      if (pos >= order.length) return finish();
      var qi = order[pos], q = u.quiz[qi];
      // 选项也打乱, 避免背位置
      var idx = PA.shuffle(q.o.map(function (_, i) { return i; }));
      page.appendChild(h('div', { class: 'q-top' },
        h('button', { class: 'iconbtn', 'aria-label': '退出测验', onclick: function () { UI.go('unit/' + u.id); } }, PA.icon('x', 20)),
        h('div', { class: 'bar' }, h('i', { style: 'width:' + (pos / order.length * 100) + '%' })),
        h('span', { class: 'q-count', text: (pos + 1) + ' / ' + order.length })));
      page.appendChild(h('div', { class: 'q-text', text: q.q }));
      if (q.fig) page.appendChild(UI.figure(q.fig, 210));
      var opts = h('div', { class: 'q-opts' }), after = h('div');
      idx.forEach(function (oi, k) {
        var b = h('button', { class: 'q-opt', 'data-ok': oi === q.a ? '1' : '0', onclick: function () { answer(oi, b); } }, h('span', { class: 'k', text: String(k + 1) }), h('span', { text: q.o[oi] }));
        opts.appendChild(b);
      });
      page.appendChild(opts); page.appendChild(after);
      function answer(oi, btn) {
        var ok = oi === q.a;
        Array.prototype.forEach.call(opts.children, function (b) {
          b.disabled = true;
          if (b.getAttribute('data-ok') === '1') b.classList.add('right');
          else if (b === btn) b.classList.add('wrong'); else b.classList.add('dim');
        });
        if (ok) right++; else wrong.push(qi);
        after.appendChild(h('div', { class: 'q-why' }, h('b', { text: ok ? '答对了。' : '再想想。' }), q.w));
        after.appendChild(h('div', { class: 'q-next' }, h('button', { class: 'btn pri big', id: 'q-next', onclick: function () { pos++; show(); } }, pos + 1 >= order.length ? '看结果' : '下一题')));
        after.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
    function finish() {
      var stars = S.quizDone(u.id, right, order.length, wrong);
      (u.terms || []).forEach(function (t, i) { S.srsAdd('t:' + u.id + ':' + i); });
      UI.refreshNav();
      var nx = C.next(u.id);
      var msg = stars === 3 ? '全对，这一课吃透了' : stars === 2 ? '不错，还有一点小漏洞' : stars === 1 ? '建议回去再读一遍' : '别急，重读一遍再来';
      page.appendChild(h('div', { class: 'result' },
        UI.stars(stars, 44, 'big-stars'),
        h('h2', { text: msg }),
        h('div', { class: 'score', text: '答对 ' + right + ' / ' + order.length + (wrong.length ? ' · 错题已加入复习' : '') }),
        h('div', { class: 'btns' },
          stars < 3 ? h('button', { class: 'btn big', onclick: function () { UI.go('unit/' + u.id); } }, '重读课文') : null,
          stars < 3 ? h('button', { class: 'btn big', onclick: function () { pos = 0; right = 0; wrong = []; order = PA.shuffle(order); show(); } }, '再做一遍') : null,
          nx ? h('button', { class: 'btn pri big', id: 'next-unit', onclick: function () { UI.go('unit/' + nx.id); } }, '下一课：' + nx.t) : h('button', { class: 'btn pri big', onclick: function () { UI.go('learn'); } }, '回到目录'))));
    }
    show();
  }, { tab: 'learn', focus: true });

  /* ---------- 调试用: 把所有示意图铺出来检查 (#/figs 或 #/figs/s3) ---------- */
  UI.route('figs', function (args, view) {
    var page = h('div', { class: 'page wide', style: 'max-width:none' });
    var grid = h('div', { class: 'gallery' });
    C.stages.forEach(function (st) {
      if (args[0] && st.id !== args[0]) return;
      st.units.forEach(function (u) {
        if (args[1] && u.id !== args[1]) return;
        u.cards.forEach(function (c) {
          (c.figs || (c.fig ? [c.fig] : [])).forEach(function (f) {
            var el = UI.figure(f, f.hgt || 230); el.style.marginTop = '0';
            grid.appendChild(h('div', null, h('div', { class: 'g-t', text: u.id + ' · ' + c.h }), el));
          });
        });
        u.quiz.forEach(function (q) { if (q.fig) { var el = UI.figure(q.fig, 210); el.style.marginTop = '0'; grid.appendChild(h('div', null, h('div', { class: 'g-t', text: u.id + ' · 题: ' + q.q }), el)); } });
      });
    });
    page.appendChild(grid);
    view.appendChild(page);
  }, { tab: 'learn' });
})();
