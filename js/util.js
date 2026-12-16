/* K线道场 — 通用小工具 (浏览器和 Node 测试共用) */
(function (root) {
  var PA = root.PA = root.PA || {};

  PA.clamp = function (x, a, b) { return x < a ? a : x > b ? b : x; };

  /* 可复现的随机数: 同一个种子永远生成同一段行情 */
  PA.rng = function (seed) {
    var a = (seed >>> 0) || 1;
    var f = function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.int = function (lo, hi) { return lo + Math.floor(f() * (hi - lo + 1)); };
    f.range = function (lo, hi) { return lo + f() * (hi - lo); };
    f.pick = function (arr) { return arr[Math.floor(f() * arr.length)]; };
    f.gauss = function () {
      var u = 0, v = 0;
      while (u === 0) u = f();
      while (v === 0) v = f();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
    /* 按权重抽一个键: {a: 3, b: 1} */
    f.weighted = function (obj) {
      var keys = Object.keys(obj), sum = 0, i;
      for (i = 0; i < keys.length; i++) sum += obj[keys[i]];
      var x = f() * sum;
      for (i = 0; i < keys.length; i++) { x -= obj[keys[i]]; if (x <= 0) return keys[i]; }
      return keys[keys.length - 1];
    };
    return f;
  };

  PA.shuffle = function (arr, rnd) {
    var a = arr.slice(), r = rnd || Math.random;
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  };
  PA.pick = function (arr) { return arr[Math.floor(Math.random() * arr.length)]; };

  PA.today = function (d) {
    d = d || new Date();
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  };
  /* 距离 1970 的天数 (本地时区), 用来算间隔复习 */
  PA.dayNo = function (d) {
    d = d || new Date();
    return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000);
  };

  PA.roundTo = function (x, step) {
    var v = Math.round(x / step) * step;
    return Math.round(v * 1e8) / 1e8;
  };
  PA.fmtPrice = function (x, digits) {
    if (x == null || isNaN(x)) return '—';
    return Number(x).toFixed(digits == null ? 2 : digits);
  };
  PA.fmtR = function (r, plus) {
    if (r == null || isNaN(r)) return '—';
    var s = (Math.round(r * 100) / 100).toFixed(2);
    if (s === '-0.00') s = '0.00';
    return (plus !== false && r > 0.004 ? '+' : '') + s + 'R';
  };
  PA.fmtMoney = function (x) {
    var neg = x < 0, v = Math.round(Math.abs(x));
    return (neg ? '−' : '') + String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  };
  PA.fmtPct = function (x) { return isNaN(x) ? '—' : Math.round(x * 100) + '%'; };

  if (typeof document === 'undefined') return;

  /* ---------- DOM ---------- */
  var SVG_TAGS = { svg: 1, path: 1, circle: 1, rect: 1, line: 1, polyline: 1, g: 1 };
  PA.h = function (tag, attrs) {
    var el = SVG_TAGS[tag] ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
    var k;
    if (attrs) {
      for (k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var v = attrs[k];
        if (v == null || v === false) continue;
        if (k === 'class') el.setAttribute('class', v);
        else if (k === 'html') el.innerHTML = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'style') el.style.cssText = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  };
  function append(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { append(el, x); }); return; }
    if (typeof c === 'string' || typeof c === 'number') c = document.createTextNode(String(c));
    el.appendChild(c);
  }
  PA.clear = function (el) { while (el.firstChild) el.removeChild(el.firstChild); return el; };
  PA.$ = function (sel, root2) { return (root2 || document).querySelector(sel); };

  PA.esc = function (s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  };

  /* 课程正文用的极简标记: **粗体**、`术语`、空行分段、以 "- " 开头的列表 */
  PA.rich = function (text) {
    var blocks = String(text).split(/\n\s*\n/), out = [];
    function inline(s) {
      return PA.esc(s)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/`([^`]+)`/g, '<span class="term">$1</span>');
    }
    blocks.forEach(function (b) {
      var lines = b.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      if (!lines.length) return;
      var isList = lines.every(function (l) { return /^- /.test(l); });
      if (isList) out.push('<ul>' + lines.map(function (l) { return '<li>' + inline(l.slice(2)) + '</li>'; }).join('') + '</ul>');
      else {
        // 段落里夹着列表: 先文字后列表
        var para = [], list = [];
        lines.forEach(function (l) { if (/^- /.test(l)) list.push(l.slice(2)); else para.push(l); });
        if (para.length) out.push('<p>' + inline(para.join('')) + '</p>');
        if (list.length) out.push('<ul>' + list.map(function (l) { return '<li>' + inline(l) + '</li>'; }).join('') + '</ul>');
      }
    });
    return out.join('');
  };

  /* ---------- 简单图标 (内联 SVG, 不依赖字体) ---------- */
  var ICONS = {
    book: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15zM4 20.5A2.5 2.5 0 0 0 6.5 23H20M8 7h8M8 11h6',
    target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01',
    candles: 'M7 3v4M7 15v6M5 7h4v8H5zM17 2v6M17 16v5M15 8h4v8h-4z',
    cards: 'M3 8h13v12H3zM7 8V4h14v12h-5',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6',
    back: 'M15 5l-7 7 7 7',
    next: 'M9 5l7 7-7 7',
    play: 'M7 4l13 8-13 8z',
    pause: 'M7 4h3v16H7zM14 4h3v16h-3z',
    step: 'M5 4l10 8-10 8zM19 4v16',
    check: 'M4 12.5l5 5L20 6.5',
    x: 'M6 6l12 12M18 6L6 18',
    star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
    flame: 'M12 22c4 0 7-3 7-7 0-3-2-5-3-7-1 2-2 3-3 3 0-3-1-6-4-9 0 4-4 7-4 12 0 5 3 8 7 8z',
    gear: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19 12l2-1-1-3-2 .5-1.5-1.5.5-2-3-1-1 2h-2l-1-2-3 1 .5 2L6 8.5 4 8l-1 3 2 1v2l-2 1 1 3 2-.5L7.5 19l-.5 2 3 1 1-2h2l1 2 3-1-.5-2 1.500-1.500 2 .5 1-3-2-1z',
    info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5h.01',
    list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
    eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
    chart: 'M4 20V4M4 20h16M7 15l4-5 3 3 5-7',
    hash: 'M9 3L7 21M17 3l-2 18M4 9h17M3 15h17',
    cycle: 'M4 12a8 8 0 0 1 14-5l2-2v6h-6l2-2a5 5 0 0 0-9 3M20 12a8 8 0 0 1-14 5l-2 2v-6h6l-2 2a5 5 0 0 0 9-3',
    upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
    download: 'M12 4v12M7 11l5 5 5-5M4 20h16',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
    calc: 'M6.5 3h11A1.5 1.5 0 0 1 19 4.500v15a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 5 19.500v-15A1.500 1.500 0 0 1 6.500 3zM8.500 7h7v3h-7zM8.500 14h.01M12 14h.01M15.500 14h.01M8.500 17.500h.01M12 17.500h.01M15.500 17.500h.01'
  };
  PA.icon = function (name, size) {
    var s = size || 20;
    var svg = PA.h('svg', { viewBox: '0 0 24 24', width: s, height: s, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'ico', 'aria-hidden': 'true' });
    svg.appendChild(PA.h('path', { d: ICONS[name] || ICONS.info }));
    return svg;
  };
})(typeof window !== 'undefined' ? window : globalThis);
