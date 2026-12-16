/* K线道场 — K线图 (自己画在 canvas 上, 不依赖任何库)
 *
 *   var c = PA.chart(host, { mode: 'full' | 'fig', digits, tick, session, tf, hideDate, showEma, showNums });
 *   c.setData(bars, n)      bars 全量, 只画前 n 根 (回放时 n 逐根增加)
 *   c.setN(n)
 *   c.setMarks([...])       标注, 格式见 fig.js
 *   c.setCounts({H, L})     数K线的标记
 *   c.setLines([{id, price, kind:'entry'|'stop'|'target'|'pos', label, drag:true}])
 *   c.setTrades([...])      已完成的交易 (画入场/出场)
 *   c.on = { barClick(i), lineDrag(id, price, done) }
 *
 * 'full': 带坐标轴、十字线、缩放拖动;  'fig': 课程里的小示意图, 静态、整段铺满。 */
(function () {
  var PA = window.PA;
  var FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", "Microsoft YaHei", sans-serif';

  PA.chart = function (host, opts) {
    opts = opts || {};
    var fig = opts.mode === 'fig';
    var cv = document.createElement('canvas');
    cv.className = 'k-canvas';
    host.appendChild(cv);
    var ctx = cv.getContext('2d');
    var C = { on: {}, opts: opts, canvas: cv };

    var bars = [], n = 0, ema = null, nums = null, dayStart = null;
    var marks = [], lines = [], trades = [], counts = null;
    var W = 0, H = 0, dpr = 1;
    var view = { barW: opts.barW || 9, right: 0, follow: true };
    var hover = null;                 // {x, y}
    var drag = null;                  // {type:'pan'|'line', …}
    var pointers = {};
    var geo = null;                   // 最近一次绘制的几何信息
    var raf = 0, dead = false;
    var col = {};

    /* ---------- 数据 ---------- */
    C.setData = function (b, count, extra) {
      bars = b || [];
      n = count == null ? bars.length : count;
      ema = (extra && extra.ema) || PA.ta.ema(bars, 20);
      nums = opts.session ? PA.ta.barNumbers(bars) : null;
      dayStart = null;
      if ((opts.tf || 5) < 1440 && !fig) {
        dayStart = new Array(bars.length);
        for (var i = 0; i < bars.length; i++) dayStart[i] = i > 0 && Math.floor(bars[i].t / 1440) !== Math.floor(bars[i - 1].t / 1440);
      }
      view.follow = true;
      C.draw();
    };
    C.setN = function (count) { n = count; C.draw(); };
    C.setMarks = function (m) { marks = m || []; C.draw(); };
    C.setLines = function (l) { if (!drag || drag.type !== 'line') { lines = l || []; C.draw(); } else { drag.pendingLines = l; } };
    C.setTrades = function (t) { trades = t || []; C.draw(); };
    C.setCounts = function (c) { counts = c; C.draw(); };
    C.setOpt = function (k, v) { opts[k] = v; C.draw(); };
    C.follow = function () { view.follow = true; C.draw(); };
    C.scrollTo = function (i) { view.follow = false; view.right = i; C.draw(); };
    C.setBarW = function (w) { view.barW = PA.clamp(w, 2, 40); C.draw(); };

    /* ---------- 尺寸 ---------- */
    function resize() {
      var r = host.getBoundingClientRect();
      var w = Math.max(40, Math.floor(r.width)), h = Math.max(40, Math.floor(r.height));
      var d = Math.min(3, window.devicePixelRatio || 1);
      if (w === W && h === H && d === dpr) return;
      W = w; H = h; dpr = d;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      cv.style.width = W + 'px'; cv.style.height = H + 'px';
      C.draw();
    }
    var ro = null;
    if (window.ResizeObserver) { ro = new ResizeObserver(resize); ro.observe(host); }
    else window.addEventListener('resize', resize);

    C.draw = function () {
      if (raf || dead) return;
      raf = requestAnimationFrame(function () { raf = 0; if (!dead) paint(); });
    };
    C.drawNow = function () { if (raf) { cancelAnimationFrame(raf); raf = 0; } resize(); paint(); };
    C.destroy = function () {
      dead = true;
      if (raf) cancelAnimationFrame(raf);
      if (ro) ro.disconnect(); else window.removeEventListener('resize', resize);
      if (cv.parentNode) cv.parentNode.removeChild(cv);
    };

    /* ---------- 颜色 (跟着页面主题走) ---------- */
    function readColors() {
      var cs = getComputedStyle(host);
      function v(name, fb) { var s = cs.getPropertyValue(name).trim(); return s || fb; }
      col.up = v('--k-up', '#1f9d6b'); col.down = v('--k-down', '#d6453d');
      col.ink = v('--ink', '#1c1b18'); col.mute = v('--mute', '#8a857a'); col.faint = v('--faint', '#b9b4a8');
      col.grid = v('--k-grid', 'rgba(0,0,0,.06)'); col.bg = v('--k-bg', '#fff');
      col.accent = v('--accent', '#b7791f'); col.ema = v('--k-ema', '#3b6fd4'); col.warn = v('--warn', '#c2410c');
      col.blue = v('--blue', '#2f6fd0');
    }
    function tone(name) {
      if (!name) return col.ink;
      return col[name] || name;
    }
    function alpha(c, a) {
      // 支持 #rrggbb 和 rgb(...)
      var m = /^#([0-9a-f]{6})$/i.exec(c);
      if (m) { var x = parseInt(m[1], 16); return 'rgba(' + (x >> 16) + ',' + ((x >> 8) & 255) + ',' + (x & 255) + ',' + a + ')'; }
      m = /^rgba?\(([^)]+)\)$/.exec(c);
      if (m) { var p = m[1].split(',').slice(0, 3).join(','); return 'rgba(' + p + ',' + a + ')'; }
      return c;
    }

    /* ---------- 绘制 ---------- */
    function paint() {
      if (!W || !H) { resize(); if (!W) return; }
      readColors();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = col.bg;
      ctx.fillRect(0, 0, W, H);
      if (!n || !bars.length) return;

      var padR = fig ? 8 : 62, padB = fig ? 6 : 22, padT = fig ? 6 : 24, padL = fig ? 8 : 0;
      // 示意图下方的成交量栏 (只有K线带 v 时才有)
      var volH = fig && opts.showVol ? 80 : 0, volBase = H - padB;
      padB += volH;
      var plotW = W - padR - padL, plotH = H - padT - padB;
      var barW, right;
      if (fig) {
        barW = Math.min(opts.figBarW || 26, plotW / (n + 0.6));
        right = n - 1;
      } else {
        barW = view.barW;
        var tail = Math.max(3, Math.round(40 / barW));
        if (view.follow) view.right = n - 1 + tail;
        var maxRight = n - 1 + Math.max(tail, plotW / barW * 0.5);
        view.right = PA.clamp(view.right, Math.min(n - 1, 4), maxRight);
        right = view.right;
      }
      var xEnd = fig ? padL + plotW - (plotW - n * barW) / 2 - barW / 2 : padL + plotW - barW / 2 - 2;
      function X(i) { return xEnd - (right - i) * barW; }
      var iMin = Math.max(0, Math.ceil(right - (xEnd - padL) / barW - 0.5));
      var iMax = Math.min(n - 1, Math.floor(right + 0.5));
      if (iMax < iMin) iMax = iMin;

      // 价格范围
      var lo = Infinity, hi = -Infinity, i, b;
      for (i = iMin; i <= iMax; i++) { b = bars[i]; if (b.l < lo) lo = b.l; if (b.h > hi) hi = b.h; }
      var span0 = hi - lo || (opts.tick || 1) * 10;
      function incl(p) { if (p == null || isNaN(p)) return; if (p < lo) lo = p; if (p > hi) hi = p; }
      if (fig) {
        marks.forEach(function (m) {
          if (m.t === 'line') { incl(m.p1); incl(m.p2); }
          else if (m.t === 'hl') incl(m.p);
          else if (m.t === 'box') { incl(m.p1); incl(m.p2); }
        });
      }
      if (fig && opts.showEma && ema) for (i = iMin; i <= iMax; i++) incl(ema[i]);
      lines.forEach(function (l) { if (l.price > lo - span0 * 1.2 && l.price < hi + span0 * 1.2) incl(l.price); });
      if (hi - lo <= 0) { hi += 1; lo -= 1; }
      var insetT = fig ? 26 : 22, insetB = fig ? 26 : 24;
      var yTop = padT + insetT, yBot = padT + plotH - insetB;
      if (yBot - yTop < 20) { yTop = padT + 4; yBot = padT + plotH - 4; }
      function Y(p) { return yBot - (p - lo) / (hi - lo) * (yBot - yTop); }
      function P(y) { return lo + (yBot - y) / (yBot - yTop) * (hi - lo); }
      geo = { X: X, Y: Y, P: P, barW: barW, right: right, xEnd: xEnd, plotW: plotW, plotH: plotH, padT: padT, padL: padL, padR: padR, padB: padB, iMin: iMin, iMax: iMax, lo: lo, hi: hi };

      var digits = opts.digits == null ? 2 : opts.digits;
      ctx.textBaseline = 'middle';

      // 网格 + 价格轴
      if (!fig) {
        var step = niceStep((hi - lo) / Math.max(2, Math.floor((yBot - yTop) / 46)));
        ctx.font = '11px ' + FONT;
        ctx.textAlign = 'left';
        var p0 = Math.ceil(P(padT + plotH) / step) * step;
        for (var p = p0; p <= P(padT); p += step) {
          var gy = Math.round(Y(p)) + 0.5;
          ctx.strokeStyle = col.grid; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(plotW, gy); ctx.stroke();
          ctx.fillStyle = col.mute;
          ctx.fillText(p.toFixed(digits), plotW + 8, gy);
        }
        ctx.strokeStyle = col.grid;
        ctx.beginPath(); ctx.moveTo(plotW + 0.5, 0); ctx.lineTo(plotW + 0.5, H - padB); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, H - padB + 0.5); ctx.lineTo(W, H - padB + 0.5); ctx.stroke();
      }

      ctx.save();
      ctx.beginPath(); ctx.rect(padL, 0, plotW, H - padB + volH); ctx.clip();

      // 色带、矩形 (在K线下面)
      marks.forEach(function (m) {
        if (m.t === 'zone') {
          var x1 = X(m.i1) - barW / 2, x2 = X(m.i2) + barW / 2, c = tone(m.color || 'accent');
          ctx.fillStyle = alpha(c, 0.10);
          ctx.fillRect(x1, padT, x2 - x1, plotH + volH);
          if (m.text) { ctx.fillStyle = c; ctx.font = '600 12px ' + FONT; ctx.textAlign = 'center'; ctx.fillText(m.text, (x1 + x2) / 2, padT + 10); }
        } else if (m.t === 'box') {
          var bx1 = X(m.i1) - barW / 2, bx2 = X(m.i2) + barW / 2, by1 = Y(Math.max(m.p1, m.p2)), by2 = Y(Math.min(m.p1, m.p2)), bc = tone(m.color || 'accent');
          ctx.fillStyle = alpha(bc, 0.09); ctx.fillRect(bx1, by1, bx2 - bx1, by2 - by1);
          ctx.strokeStyle = alpha(bc, 0.7); ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
          ctx.strokeRect(Math.round(bx1) + 0.5, Math.round(by1) + 0.5, Math.round(bx2 - bx1), Math.round(by2 - by1));
          ctx.setLineDash([]);
        } else if (m.t === 'hi') {
          var hb = bars[m.i];
          if (!hb) return;
          var hx = X(m.i), hw = Math.max(barW, 12) + 6;
          ctx.fillStyle = alpha(col.accent, 0.22);
          roundRect(hx - hw / 2, Y(hb.h) - 7, hw, Y(hb.l) - Y(hb.h) + 14, 5); ctx.fill();
          ctx.strokeStyle = alpha(col.accent, 0.9); ctx.lineWidth = 1.2;
          roundRect(hx - hw / 2, Y(hb.h) - 7, hw, Y(hb.l) - Y(hb.h) + 14, 5); ctx.stroke();
        }
      });

      // 交易日分隔线
      if (dayStart) {
        ctx.strokeStyle = alpha(col.mute, 0.35); ctx.lineWidth = 1; ctx.setLineDash([2, 4]);
        for (i = iMin; i <= iMax; i++) if (dayStart[i]) {
          var sx = Math.round(X(i) - barW / 2) + 0.5;
          ctx.beginPath(); ctx.moveTo(sx, padT); ctx.lineTo(sx, padT + plotH); ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      // 均线
      if (opts.showEma !== false && ema && (!fig || opts.showEma)) {
        ctx.strokeStyle = col.ema; ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
        ctx.beginPath();
        var started = false;
        for (i = Math.max(0, iMin - 1); i <= iMax; i++) {
          var ex = X(i), ey = Y(ema[i]);
          if (!started) { ctx.moveTo(ex, ey); started = true; } else ctx.lineTo(ex, ey);
        }
        ctx.stroke();
      }

      // K线
      var bw = Math.max(1, Math.floor(barW * 0.68));
      if (bw > 2 && bw % 2 === 0) bw -= 1;
      var half = Math.floor(bw / 2);
      for (i = iMin; i <= iMax; i++) {
        b = bars[i];
        var xc = Math.round(X(i));
        var yh = Math.round(Y(b.h)), yl = Math.round(Y(b.l)), yo = Math.round(Y(b.o)), yc = Math.round(Y(b.c));
        ctx.fillStyle = b.c > b.o ? col.up : b.c < b.o ? col.down : col.mute;
        ctx.fillRect(xc, yh, 1, Math.max(1, yl - yh));
        var top = Math.min(yo, yc);
        ctx.fillRect(xc - half, top, bw, Math.max(1, Math.abs(yc - yo)));
      }

      // 成交量 (上面留两行写字, 被标注的那几根画成实色)
      if (volH) {
        var vMax = 0, vSep = volBase - volH + 4.5, vTop = vSep + 35, vLab = {};
        for (i = iMin; i <= iMax; i++) if (bars[i].v > vMax) vMax = bars[i].v;
        marks.forEach(function (m) { if (m.t === 'vol') vLab[m.i] = 1; });
        ctx.strokeStyle = col.grid; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padL, vSep); ctx.lineTo(padL + plotW, vSep); ctx.stroke();
        var vw = Math.max(2, bw - 2);
        for (i = iMin; i <= iMax; i++) {
          b = bars[i];
          var vh = Math.max(2, Math.round((b.v || 0) / (vMax || 1) * (volBase - vTop)));
          ctx.fillStyle = alpha(b.c > b.o ? col.up : b.c < b.o ? col.down : col.mute, vLab[i] ? 1 : 0.5);
          ctx.fillRect(Math.round(X(i)) - Math.floor(vw / 2), volBase - vh, vw, vh);
        }
        ctx.font = '10px ' + FONT; ctx.textAlign = 'left'; ctx.fillStyle = col.faint;
        ctx.fillText('成交量', padL + 2, vSep + 10);
        var vRows = [[[padL, padL + 8 + ctx.measureText('成交量').width]], []];
        ctx.font = '600 11px ' + FONT; ctx.textAlign = 'center';
        marks.filter(function (m) { return m.t === 'vol' && bars[m.i] && m.text; }).sort(function (p, q) { return p.i - q.i; }).forEach(function (m) {
          var tw = ctx.measureText(m.text).width / 2 + 4, tx = PA.clamp(X(m.i), padL + tw, padL + plotW - tw), row = 0;
          function hit(r) { return vRows[r].some(function (o) { return tx - tw < o[1] && tx + tw > o[0]; }); }
          if (hit(0)) row = hit(1) ? 0 : 1;
          vRows[row].push([tx - tw, tx + tw]);
          ctx.fillStyle = tone(m.color || 'ink');
          ctx.fillText(m.text, tx, vSep + 10 + row * 13);
        });
      }

      // 每根K线上下已经占用的高度 (避免文字叠在一起)
      var above = {}, below = {};
      function slot(map, idx, hgt) { var o = map[idx] || 0; map[idx] = o + hgt; return o; }

      // K线序号
      if (nums && opts.showNums !== false && !fig && barW >= 5) {
        var st = barW >= 15 ? 1 : barW >= 8 ? 2 : barW >= 5.5 ? 5 : 10;
        ctx.font = '9px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = col.faint;
        for (i = iMin; i <= iMax; i++) {
          if (nums[i] % st !== 0 && nums[i] !== 1) continue;
          ctx.fillText(String(nums[i]), X(i), Y(bars[i].l) + 9 + slot(below, i, 11));
        }
      }
      // 数K线 H/L
      if (counts && barW >= 5) {
        ctx.font = '700 10px ' + FONT; ctx.textAlign = 'center';
        for (i = iMin; i <= iMax; i++) {
          var hcount = counts.H[i], lcount = counts.L[i];
          if (hcount && hcount <= 4) { ctx.fillStyle = col.up; ctx.fillText('H' + hcount, X(i), Y(bars[i].l) + 9 + slot(below, i, 12)); }
          if (lcount && lcount <= 4) { ctx.fillStyle = col.down; ctx.fillText('L' + lcount, X(i), Y(bars[i].h) - 9 - slot(above, i, 12)); }
        }
      }

      var placed = [];
      // 线
      marks.forEach(function (m) {
        if (m.t === 'line') {
          var c = tone(m.color || 'ink');
          var x1 = X(m.i1), y1 = Y(m.p1), x2 = X(m.i2), y2 = Y(m.p2);
          if (m.ext && x2 !== x1) { var k = (y2 - y1) / (x2 - x1), xr = padL + plotW; y2 = y2 + k * (xr - x2); x2 = xr; }
          ctx.strokeStyle = c; ctx.lineWidth = 1.5; ctx.setLineDash(m.dash ? [5, 4] : []);
          ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]);
        } else if (m.t === 'hl') {
          var hc = tone(m.color || 'mute');
          var hx1 = X(m.i1) - barW / 2, hx2 = X(m.i2) + barW / 2, hy = Math.round(Y(m.p)) + 0.5;
          ctx.strokeStyle = hc; ctx.lineWidth = 1.2; ctx.setLineDash([5, 4]);
          ctx.beginPath(); ctx.moveTo(hx1, hy); ctx.lineTo(hx2, hy); ctx.stroke(); ctx.setLineDash([]);
          if (m.text) {
            ctx.font = '600 11px ' + FONT; ctx.textAlign = 'right';
            var hw2 = ctx.measureText(m.text).width, hty = hy + (m.below ? 10 : -9);
            var hxr = m.left ? hx1 + hw2 + 2 : hx2;                                                    // 文字右端
            ctx.fillStyle = alpha(col.bg, 0.86); ctx.fillRect(hxr - hw2 - 4, hty - 8, hw2 + 6, 15);   // 垫一层底色, 压在K线上也看得清
            ctx.fillStyle = hc; ctx.fillText(m.text, hxr, hty);
            placed.push({ x: hxr - hw2 / 2, y: hty, hw: hw2 / 2 + 3 });
          }
        }
      });

      // 矩形的文字: 画在K线上面, 依次试 框上方 → 框内 → 框下方, 挑一个不压住K线和其他文字的位置
      marks.forEach(function (m) {
        if (m.t !== 'box' || !m.text) return;
        var bx1 = X(m.i1) - barW / 2, bx2 = X(m.i2) + barW / 2, by1 = Y(Math.max(m.p1, m.p2)), by2 = Y(Math.min(m.p1, m.p2));
        ctx.font = '600 12px ' + FONT; ctx.textAlign = 'center';
        var hw = ctx.measureText(m.text).width / 2 + 3, cx = (bx1 + bx2) / 2, xl = bx1 + hw + 3, xr = bx2 - hw - 3;
        var inside = by2 - by1 >= 18 && bx2 - bx1 >= hw * 2 + 6;
        var cands = [[cx, by1 - 9]];
        if (inside) cands.push([xr, by1 + 10], [xl, by1 + 10]);
        cands.push([xr, by1 - 9], [xl, by1 - 9], [cx, by2 + 10], [xr, by2 + 10], [xl, by2 + 10]);
        if (inside) cands.push([xr, by2 - 9], [xl, by2 - 9]);
        function free(x, y) {
          if (y < padT + 7 || y > padT + plotH - 7 || x - hw < padL || x + hw > padL + plotW) return false;
          for (var j = iMin; j <= iMax; j++) {
            if (Math.abs(X(j) - x) >= hw + bw / 2 + 1) continue;
            if (Y(bars[j].h) - 2 < y + 7 && Y(bars[j].l) + 2 > y - 7) return false;
          }
          for (var k = 0; k < placed.length; k++) if (Math.abs(placed[k].x - x) < placed[k].hw + hw && Math.abs(placed[k].y - y) < 14) return false;
          for (var a = 0; a < marks.length; a++) {                      // 给入场箭头和它的文字留出位置
            var am = marks[a], ab = bars[am.i];
            if ((am.t !== 'buy' && am.t !== 'sell') || !ab || Math.abs(X(am.i) - x) >= hw + (am.text ? 34 : 10)) continue;
            var a1 = am.t === 'buy' ? Y(ab.l) : Y(ab.h) - (am.text ? 42 : 22), a2 = am.t === 'buy' ? Y(ab.l) + (am.text ? 42 : 22) : Y(ab.h);
            if (a1 < y + 7 && a2 > y - 7) return false;
          }
          return true;
        }
        var pick = null;
        for (var q = 0; q < cands.length && !pick; q++) if (free(cands[q][0], cands[q][1])) pick = cands[q];
        if (!pick) { pick = cands[0]; ctx.fillStyle = alpha(col.bg, 0.86); ctx.fillRect(pick[0] - hw, pick[1] - 8, hw * 2, 15); }
        ctx.fillStyle = tone(m.color || 'accent');
        ctx.fillText(m.text, pick[0], pick[1]);
        placed.push({ x: pick[0], y: pick[1], hw: hw });
      });

      // 已完成的交易
      trades.forEach(function (t) {
        if (t.iExit < iMin || t.iEntry > iMax) return;
        var c = t.r >= 0 ? col.up : col.down;
        var x1 = X(t.iEntry), y1 = Y(t.entry), x2 = X(t.iExit), y2 = Y(t.exit);
        ctx.strokeStyle = alpha(c, 0.85); ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]);
        tri(x1, y1, t.side === 'long' ? 1 : -1, col.blue, 5);
        ctx.fillStyle = col.bg; ctx.strokeStyle = c; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x2, y2, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });

      // 文字标注、箭头。文字会自动避开它盖住的K线和已经放好的文字; 被挤远了就补一条细引线。
      function placeText(text, i, up, own, color) {
        ctx.font = '600 12px ' + FONT; ctx.textAlign = 'center';
        var hw = ctx.measureText(text).width / 2 + 3;
        var x = PA.clamp(X(i), padL + hw, padL + plotW - hw);
        var y = own, j;
        for (j = iMin; j <= iMax; j++) {
          if (j === i || Math.abs(X(j) - x) >= hw + bw / 2 + 1) continue;
          var edge = up ? Y(bars[j].h) - 11 - (above[j] || 0) : Y(bars[j].l) + 11 + (below[j] || 0);
          if (up ? edge < y : edge > y) y = edge;
        }
        var guard = 0, hit = true;
        while (hit && guard++ < 12) {
          hit = false;
          for (j = 0; j < placed.length; j++) {
            var r = placed[j];
            if (Math.abs(r.x - x) < r.hw + hw && Math.abs(r.y - y) < 14) { y += up ? -15 : 15; hit = true; break; }
          }
        }
        y = PA.clamp(y, padT + 8, padT + plotH - 8);
        placed.push({ x: x, y: y, hw: hw });
        if (Math.abs(y - own) > 20) {
          ctx.strokeStyle = alpha(color, 0.45); ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(X(i), own + (up ? 6 : -6)); ctx.lineTo(x, y + (up ? 8 : -8)); ctx.stroke();
        }
        ctx.fillStyle = color;
        ctx.fillText(text, x, y);
      }
      var arrowText = [];
      marks.forEach(function (m) {
        var mb = bars[m.i];
        if (!mb || (m.t !== 'buy' && m.t !== 'sell')) return;
        var buy = m.t === 'buy', c2 = buy ? col.up : col.down;
        var ay = buy ? Y(mb.l) + 10 + slot(below, m.i, m.text ? 30 : 14) : Y(mb.h) - 10 - slot(above, m.i, m.text ? 30 : 14);
        tri(X(m.i), ay, buy ? 1 : -1, c2, 6);
        placed.push({ x: X(m.i), y: ay, hw: 9 });
        if (m.text) arrowText.push({ text: m.text, i: m.i, up: !buy, y: ay + (buy ? 15 : -15), c: c2 });
      });
      marks.forEach(function (m) {
        var mb = bars[m.i];
        if (!mb || m.t !== 'lab') return;
        var up = m.pos !== 'below';
        var own = up ? Y(mb.h) - 11 - slot(above, m.i, 15) : Y(mb.l) + 11 + slot(below, m.i, 15);
        placeText(m.text, m.i, up, own, tone(m.color || 'ink'));
      });
      arrowText.forEach(function (a) { placeText(a.text, a.i, a.up, a.y, a.c); });
      ctx.restore();

      if (fig) return;

      // 时间轴
      drawTimeAxis(X, iMin, iMax, barW, plotW);

      // 订单线
      lines.forEach(function (l) {
        var c = l.kind === 'stop' ? col.down : l.kind === 'target' ? col.up : col.blue;
        var py = Y(l.price), off = py < padT + 2 || py > padT + plotH - 2;
        var ly = Math.round(PA.clamp(py, padT + 2, padT + plotH - 2)) + 0.5;
        l._y = ly;
        ctx.strokeStyle = c; ctx.lineWidth = 1.2; ctx.setLineDash(l.kind === 'pos' ? [] : [6, 4]);
        if (!off) { ctx.beginPath(); ctx.moveTo(0, ly); ctx.lineTo(plotW, ly); ctx.stroke(); }
        ctx.setLineDash([]);
        // 左侧说明
        var text = l.label + (off ? (py < padT ? ' ↑' : ' ↓') : '');
        ctx.font = '600 11px ' + FONT; ctx.textAlign = 'left';
        var tw = ctx.measureText(text).width + 12 + (l.drag ? 12 : 0);
        ctx.fillStyle = c; roundRect(6, ly - 9, tw, 18, 4); ctx.fill();
        ctx.fillStyle = '#fff';
        if (l.drag) { ctx.fillRect(11, ly - 3, 7, 1.5); ctx.fillRect(11, ly + 1.5, 7, 1.5); }
        ctx.fillText(text, 12 + (l.drag ? 12 : 0), ly + 0.5);
        // 右侧价格
        ctx.fillStyle = c; ctx.fillRect(plotW + 1, ly - 9, padR - 1, 18);
        ctx.fillStyle = '#fff'; ctx.font = '600 11px ' + FONT;
        ctx.fillText(l.price.toFixed(digits), plotW + 8, ly + 0.5);
      });

      // 最新价
      var lb = bars[n - 1], lastY = Math.round(Y(lb.c)) + 0.5;
      if (lastY > padT && lastY < padT + plotH) {
        ctx.strokeStyle = alpha(col.ink, 0.35); ctx.lineWidth = 1; ctx.setLineDash([1, 3]);
        ctx.beginPath(); ctx.moveTo(0, lastY); ctx.lineTo(plotW, lastY); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = col.ink; ctx.fillRect(plotW + 1, lastY - 9, padR - 1, 18);
        ctx.fillStyle = col.bg; ctx.font = '600 11px ' + FONT; ctx.textAlign = 'left';
        ctx.fillText(lb.c.toFixed(digits), plotW + 8, lastY + 0.5);
      }

      // 十字线 + 图例
      var hi2 = null;
      if (hover && hover.x < plotW && hover.y > padT && hover.y < padT + plotH && !(drag && drag.type === 'line')) {
        hi2 = PA.clamp(Math.round(right - (xEnd - hover.x) / barW), iMin, iMax);
        var cx = Math.round(X(hi2)) + 0.5, cy = Math.round(hover.y) + 0.5;
        ctx.strokeStyle = alpha(col.ink, 0.4); ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + plotH); ctx.moveTo(0, cy); ctx.lineTo(plotW, cy); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = col.mute; ctx.fillRect(plotW + 1, cy - 9, padR - 1, 18);
        ctx.fillStyle = col.bg; ctx.font = '600 11px ' + FONT; ctx.textAlign = 'left';
        ctx.fillText(P(hover.y).toFixed(digits), plotW + 8, cy);
      }
      var li = hi2 == null ? n - 1 : hi2, q = bars[li];
      ctx.font = '11px ' + FONT; ctx.textAlign = 'left';
      var parts = [];
      if (nums) parts.push('#' + nums[li]);
      var ts = timeText(q.t, true);
      if (ts) parts.push(ts);
      parts.push('开 ' + q.o.toFixed(digits), '高 ' + q.h.toFixed(digits), '低 ' + q.l.toFixed(digits), '收 ' + q.c.toFixed(digits));
      var legend = parts.join('   ');
      if (ctx.measureText(legend).width > plotW - 16) legend = parts.slice(nums ? 1 : 0).join('  ');
      if (ctx.measureText(legend).width > plotW - 16) legend = parts.slice(-4).join(' ');
      ctx.fillStyle = col.mute;
      ctx.fillText(legend, 8, 12);
      if (opts.showEma !== false && ctx.measureText(legend).width < plotW - 110) {
        ctx.fillStyle = col.ema; ctx.textAlign = 'right';
        ctx.fillText('EMA20 ' + ema[li].toFixed(digits), plotW - 8, 12);
      }
    }

    function tri(x, y, dir, c, s) {
      ctx.fillStyle = c;
      ctx.beginPath();
      if (dir > 0) { ctx.moveTo(x, y - s); ctx.lineTo(x + s, y + s * 0.8); ctx.lineTo(x - s, y + s * 0.8); }
      else { ctx.moveTo(x, y + s); ctx.lineTo(x + s, y - s * 0.8); ctx.lineTo(x - s, y - s * 0.8); }
      ctx.closePath(); ctx.fill();
    }
    function roundRect(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
    }
    function niceStep(raw) {
      var tick = opts.tick || 0.01;
      var pow = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), f = raw / pow;
      var s = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
      return Math.max(s, tick);
    }
    function p2(x) { return (x < 10 ? '0' : '') + x; }
    function timeText(t, full) {
      var tf = opts.tf || 5;
      if (opts.hideDate && tf >= 1440) return '';
      var d = new Date(t * 60000);
      var hm = p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes());
      var md = (d.getUTCMonth() + 1) + '/' + d.getUTCDate();
      if (tf >= 1440) return d.getUTCFullYear() + '/' + md;
      if (opts.hideDate) return hm;
      return full ? md + ' ' + hm : hm;
    }
    function drawTimeAxis(X, iMin, iMax, barW, plotW) {
      var tf = opts.tf || 5, y = H - 11, i, d, lastX = -1e9;
      ctx.font = '10.5px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = col.mute;
      function put(x, text, strong) {
        if (x - lastX < 46 || x < 16 || x > plotW - 16) return;
        ctx.fillStyle = strong ? col.ink : col.mute;
        ctx.fillText(text, x, y);
        lastX = x;
      }
      if (tf >= 1440) {
        if (opts.hideDate) {
          var every = Math.max(10, Math.ceil(70 / barW / 10) * 10);
          for (i = iMin; i <= iMax; i++) if (i % every === 0) put(X(i), '第' + i + '根');
          return;
        }
        var perMonth = 21 * barW, mode = perMonth >= 50 ? 1 : perMonth * 3 >= 50 ? 3 : 12;
        for (i = Math.max(1, iMin); i <= iMax; i++) {
          d = new Date(bars[i].t * 60000);
          var pm = new Date(bars[i - 1].t * 60000).getUTCMonth(), m = d.getUTCMonth();
          if (m === pm) continue;
          if (m === 0) put(X(i), String(d.getUTCFullYear()), true);
          else if (mode === 1 || (mode === 3 && m % 3 === 0)) put(X(i), (m + 1) + '月');
        }
        return;
      }
      var steps = [15, 30, 60, 120, 240, 480, 720], stepMin = 1440;
      for (var s = 0; s < steps.length; s++) if (steps[s] / tf * barW >= 58 && steps[s] >= tf) { stepMin = steps[s]; break; }
      // 换日的标签优先, 普通的时刻标签要给它让位
      var dayX = [];
      if (dayStart) for (i = iMin; i <= iMax; i++) if (dayStart[i]) dayX.push(X(i));
      function nearDay(x) { for (var k = 0; k < dayX.length; k++) if (Math.abs(dayX[k] - x) < 44) return true; return false; }
      for (i = iMin; i <= iMax; i++) {
        d = new Date(bars[i].t * 60000);
        var mod = d.getUTCHours() * 60 + d.getUTCMinutes();
        if (dayStart && dayStart[i]) {
          lastX = -1e9;
          put(X(i), opts.hideDate ? '次日' : (d.getUTCMonth() + 1) + '/' + d.getUTCDate(), true);
        } else if (mod % stepMin === 0 && !nearDay(X(i))) put(X(i), p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()));
      }
    }

    /* ---------- 交互 ---------- */
    if (!fig && opts.interactive !== false) {
      cv.style.touchAction = 'none';
      cv.addEventListener('pointerdown', function (e) {
        if (!geo) return;
        var pt = pos(e);
        pointers[e.pointerId] = pt;
        try { cv.setPointerCapture(e.pointerId); } catch (err) { /* 老浏览器 */ }
        var ids = Object.keys(pointers);
        if (ids.length === 2) {
          var a = pointers[ids[0]], b = pointers[ids[1]];
          drag = { type: 'pinch', d0: Math.abs(a.x - b.x) || 1, w0: view.barW, right0: view.right, cx: (a.x + b.x) / 2 };
          return;
        }
        var ln = hitLine(pt);
        if (ln) { drag = { type: 'line', line: ln, moved: false }; cv.style.cursor = 'ns-resize'; return; }
        drag = { type: 'pan', x0: pt.x, y0: pt.y, right0: view.right, moved: false };
      });
      cv.addEventListener('pointermove', function (e) {
        var pt = pos(e);
        if (pointers[e.pointerId]) pointers[e.pointerId] = pt;
        if (!geo) return;
        if (drag && drag.type === 'pinch') {
          var ids = Object.keys(pointers);
          if (ids.length < 2) return;
          var a = pointers[ids[0]], b = pointers[ids[1]];
          zoomAt(drag.cx, drag.w0 * (Math.abs(a.x - b.x) || 1) / drag.d0);
          return;
        }
        if (drag && drag.type === 'line') {
          drag.moved = true;
          var price = PA.roundTo(geo.P(PA.clamp(pt.y, geo.padT, geo.padT + geo.plotH)), opts.tick || 0.01);
          drag.line.price = price;
          if (C.on.lineDrag) C.on.lineDrag(drag.line.id, price, false);
          C.draw();
          return;
        }
        if (drag && drag.type === 'pan') {
          if (Math.abs(pt.x - drag.x0) > 4 || Math.abs(pt.y - drag.y0) > 4) drag.moved = true;
          if (drag.moved) {
            view.follow = false;
            view.right = drag.right0 - (pt.x - drag.x0) / view.barW;
            if (view.right >= n - 1 + Math.max(3, Math.round(40 / view.barW)) - 0.5) view.follow = true;
          }
        }
        hover = e.pointerType === 'touch' && !drag ? null : pt;
        cv.style.cursor = hitLine(pt) ? 'ns-resize' : (drag ? 'grabbing' : 'crosshair');
        C.draw();
      });
      var up = function (e) {
        var pt = pos(e);
        delete pointers[e.pointerId];
        var d = drag;
        drag = null;
        if (!d) return;
        if (d.type === 'line') {
          var pending = d.pendingLines;
          if (d.moved && C.on.lineDrag) C.on.lineDrag(d.line.id, d.line.price, true);
          if (pending) { lines = pending; }
          C.draw();
        } else if (d.type === 'pan' && !d.moved && geo && C.on.barClick && pt.x < geo.plotW) {
          var i = Math.round(geo.right - (geo.xEnd - pt.x) / geo.barW);
          if (i >= 0 && i < n) C.on.barClick(i, geo.P(pt.y));
        }
        if (e.pointerType === 'touch') hover = null;
        cv.style.cursor = 'crosshair';
        C.draw();
      };
      cv.addEventListener('pointerup', up);
      cv.addEventListener('pointercancel', up);
      cv.addEventListener('pointerleave', function () { if (!drag) { hover = null; C.draw(); } });
      cv.addEventListener('wheel', function (e) {
        if (!geo) return;
        e.preventDefault();
        var pt = pos(e);
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !e.ctrlKey) {
          view.follow = false;
          view.right += e.deltaX / view.barW;
          C.draw();
          return;
        }
        zoomAt(pt.x, view.barW * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)));
      }, { passive: false });
      cv.addEventListener('dblclick', function () { view.follow = true; view.barW = opts.barW || 9; C.draw(); });
    }
    function pos(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    function hitLine(pt) {
      for (var i = lines.length - 1; i >= 0; i--) {
        var l = lines[i];
        if (l.drag && l._y != null && Math.abs(pt.y - l._y) <= 8) return l;
      }
      return null;
    }
    function zoomAt(x, w) {
      w = PA.clamp(w, 2, 40);
      if (!geo) return;
      var idx = geo.right - (geo.xEnd - x) / view.barW;      // 光标下的那根
      view.barW = w;
      if (!view.follow) view.right = idx + (geo.xEnd - x) / w;
      C.draw();
    }

    C.geo = function () { return geo; };
    resize();
    return C;
  };

  /* 课程里的示意图: 一行搞定 */
  PA.figure = function (host, spec, height) {
    var built = PA.fig.build(spec);
    host.style.height = ((height || spec.hgt || 230) + (built.hasVol ? 72 : 0)) + 'px';
    var c = PA.chart(host, { mode: 'fig', showEma: built.showEma, showVol: built.hasVol, figBarW: spec.bw });
    c.setData(built.bars, built.bars.length, { ema: built.ema });
    c.setMarks(built.marks);
    return c;
  };
})();
