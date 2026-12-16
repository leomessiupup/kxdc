/* K线道场 — 页面框架: 路由、导航、主题、提示、弹窗 */
(function () {
  var PA = window.PA, h = PA.h;
  var UI = PA.ui = {};
  var routes = {}, cleanups = [], charts = [];
  var view, navEl;

  var TABS = [
    { id: 'learn', label: '学习', icon: 'book' },
    { id: 'drills', label: '训练', icon: 'target' },
    { id: 'sim', label: '模拟', icon: 'candles' },
    { id: 'pos', label: '仓位', icon: 'calc' },
    { id: 'review', label: '复习', icon: 'cards' },
    { id: 'me', label: '我的', icon: 'user' }
  ];

  UI.route = function (name, fn, opt) { routes[name] = { fn: fn, opt: opt || {} }; };
  UI.go = function (hash) {
    if (location.hash === '#/' + hash) render(); else location.hash = '#/' + hash;
  };
  UI.back = function (fallback) {
    if (UI._depth > 0) history.back(); else UI.go(fallback || 'learn');
  };
  UI._depth = 0;

  /* 页面离开时要做的清理 (销毁图表、解绑键盘) */
  UI.onLeave = function (fn) { cleanups.push(fn); };
  UI.track = function (chart) { charts.push(chart); return chart; };

  function render() {
    var parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
    var name = parts[0] || 'learn';
    var r = routes[name];
    if (!r) { name = 'learn'; r = routes.learn; parts = ['learn']; }
    cleanups.splice(0).forEach(function (f) { try { f(); } catch (e) { /* 忽略 */ } });
    charts.splice(0).forEach(function (c) { c.destroy(); });
    PA.clear(view);
    window.scrollTo(0, 0);
    var focus = typeof r.opt.focus === 'function' ? r.opt.focus(parts) : !!r.opt.focus;
    document.body.classList.toggle('focus', focus);
    var tab = r.opt.tab || name;
    Array.prototype.forEach.call(navEl.querySelectorAll('.nav-b'), function (b) { b.classList.toggle('on', b.getAttribute('data-nav') === tab); });
    UI.refreshNav();
    r.fn(parts.slice(1), view);
  }

  UI.refreshNav = function () {
    var due = PA.store.srsDue().length;
    var b = navEl.querySelector('[data-nav="review"]');
    var dot = b.querySelector('.dot');
    if (due && !dot) b.appendChild(h('span', { class: 'dot', text: due > 99 ? '99+' : String(due) }));
    else if (due && dot) dot.textContent = due > 99 ? '99+' : String(due);
    else if (!due && dot) b.removeChild(dot);
  };

  /* ---------- 主题 ---------- */
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  UI.applyTheme = function () {
    var t = PA.store.get('theme');
    var dark = t === 'dark' || (t === 'auto' && mq && mq.matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    document.documentElement.setAttribute('data-up', PA.store.get('upColor'));
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#121110' : '#f3f0e8');
    charts.forEach(function (c) { c.draw(); });
  };
  if (mq) { var onMq = function () { UI.applyTheme(); }; if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq); }

  /* ---------- 提示条 ---------- */
  var toastEl, toastTimer;
  UI.toast = function (msg, kind, ms) {
    if (!toastEl) { toastEl = h('div', { class: 'toast', role: 'status' }); document.body.appendChild(toastEl); }
    toastEl.textContent = msg;
    toastEl.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.className = 'toast'; }, ms || 2200);
  };

  /* ---------- 弹窗 ---------- */
  UI.modal = function (build, opt) {
    opt = opt || {};
    var box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' });
    var bg = h('div', { class: 'modal-bg' }, box);
    function close() { if (bg.parentNode) bg.parentNode.removeChild(bg); document.removeEventListener('keydown', onKey); if (opt.onClose) opt.onClose(); }
    function onKey(e) { if (e.key === 'Escape' && !opt.sticky) close(); }
    bg.addEventListener('click', function (e) { if (e.target === bg && !opt.sticky) close(); });
    document.addEventListener('keydown', onKey);
    build(box, close);
    document.body.appendChild(bg);
    UI.onLeave(close);
    return close;
  };
  UI.confirm = function (title, text, okLabel, onOk) {
    UI.modal(function (box, close) {
      box.appendChild(h('h3', { text: title }));
      box.appendChild(h('p', { class: 'muted mt8', text: text }));
      box.appendChild(h('div', { class: 'row mt24', style: 'justify-content:flex-end' },
        h('button', { class: 'btn', onclick: close }, '取消'),
        h('button', { class: 'btn pri', onclick: function () { close(); onOk(); } }, okLabel || '确定')));
    });
  };

  /* ---------- 小部件 ---------- */
  UI.stars = function (n, size, cls) {
    var el = h('span', { class: cls || 'stars', 'aria-label': n + ' 星' });
    for (var i = 0; i < 3; i++) { var s = PA.icon('star', size || 15); if (i < n) s.setAttribute('class', 'ico on'); el.appendChild(s); }
    return el;
  };
  UI.topbar = function (title, backTo, right) {
    return h('div', { class: 'topbar' },
      h('button', { class: 'iconbtn', 'aria-label': '返回', onclick: function () { UI.go(backTo); } }, PA.icon('back', 22)),
      h('h2', { class: 'grow', text: title || '' }), right || null);
  };
  /* 课程示意图 */
  UI.figure = function (spec, height) {
    var host = h('div', { class: 'k-host' });
    var fig = h('figure', { class: 'figure' }, host, spec.cap ? h('figcaption', { text: spec.cap }) : null);
    // 先挂到页面上再画, 才量得到宽度
    setTimeout(function () {
      try { UI.track(PA.figure(host, spec, height)); }
      catch (e) { host.textContent = '示意图出错: ' + e.message; host.style.padding = '12px'; }
    }, 0);
    return fig;
  };
  UI.seg = function (items, value, onChange) {
    var el = h('div', { class: 'seg', role: 'tablist' });
    items.forEach(function (it) {
      var b = h('button', { class: it[0] === value ? 'on' : '', text: it[1], onclick: function () {
        Array.prototype.forEach.call(el.children, function (c) { c.className = ''; });
        b.className = 'on'; onChange(it[0]);
      } });
      el.appendChild(b);
    });
    return el;
  };

  /* ---------- 启动 ---------- */
  UI.start = function () {
    var root = document.getElementById('app');
    navEl = h('nav', { class: 'nav', 'aria-label': '主导航' },
      h('div', { class: 'nav-brand' }, h('i', { html: UI.LOGO }), 'K线', h('br'), '道场'),
      TABS.map(function (t) {
        return h('button', { class: 'nav-b', 'data-nav': t.id, onclick: function () { UI.go(t.id); } }, PA.icon(t.icon, 22), h('span', { text: t.label }));
      }));
    view = h('main', { class: 'view', id: 'view' });
    root.appendChild(h('div', { class: 'shell' }, navEl, view));
    UI.applyTheme();
    window.addEventListener('hashchange', function () { UI._depth++; render(); });
    render();
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !/[?&]nosw/.test(location.search)) {
      navigator.serviceWorker.register('sw.js').catch(function () { /* 离线缓存不可用也不影响使用 */ });
    }
  };

  UI.LOGO = '<svg viewBox="0 0 64 64" width="34" height="34"><rect width="64" height="64" rx="14" fill="#1e1c17"/><rect x="15" y="10" width="2.5" height="40" fill="#e0a44c"/><rect x="10.5" y="18" width="11.5" height="24" rx="1.5" fill="#e0a44c"/><rect x="30.7" y="16" width="2.5" height="38" fill="#f3f0e8"/><rect x="26.2" y="26" width="11.5" height="20" rx="1.5" fill="none" stroke="#f3f0e8" stroke-width="2.5"/><rect x="46.5" y="8" width="2.5" height="34" fill="#e0a44c"/><rect x="42" y="13" width="11.5" height="20" rx="1.5" fill="#e0a44c"/></svg>';
})();
