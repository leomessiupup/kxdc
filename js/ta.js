/* K线道场 — 读图用的计算: 均线、K线分类、数K线 (H1/H2/L1/L2)、摆动点
 * 纯函数, 不碰页面, 浏览器和 Node 测试都能用。bars = [{t,o,h,l,c}] */
(function (root) {
  var PA = root.PA = root.PA || {};
  var TA = PA.ta = {};

  /* 指数移动平均。Al Brooks 只用一条 20 EMA。 */
  TA.ema = function (bars, len) {
    len = len || 20;
    var k = 2 / (len + 1), out = new Array(bars.length), e = 0;
    for (var i = 0; i < bars.length; i++) {
      e = i === 0 ? bars[0].c : bars[i].c * k + e * (1 - k);
      out[i] = e;
    }
    return out;
  };

  /* 最近 len 根的平均振幅 (不含跳空), 当作「一根普通K线有多大」的尺子 */
  TA.avgRange = function (bars, len) {
    len = len || 20;
    var out = new Array(bars.length), sum = 0;
    for (var i = 0; i < bars.length; i++) {
      sum += bars[i].h - bars[i].l;
      if (i >= len) sum -= bars[i - len].h - bars[i - len].l;
      out[i] = sum / Math.min(i + 1, len);
    }
    return out;
  };

  /* 一根K线的「长相」。avg 是近期平均振幅 (可不传)。 */
  TA.bar = function (bars, i, avg) {
    var b = bars[i], p = i > 0 ? bars[i - 1] : null;
    var range = b.h - b.l, body = Math.abs(b.c - b.o);
    var bodyPct = range > 0 ? body / range : 0;
    var closePos = range > 0 ? (b.c - b.l) / range : 0.5;   // 0 = 收在最低, 1 = 收在最高
    var dir = b.c > b.o ? 1 : b.c < b.o ? -1 : 0;
    var big = avg ? range >= 0.8 * avg : true;
    var kind;
    if (bodyPct < 0.3 || dir === 0) kind = 'doji';
    else if (dir > 0) kind = (bodyPct >= 0.6 && closePos >= 0.75 && big) ? 'bullStrong' : 'bull';
    else kind = (bodyPct >= 0.6 && closePos <= 0.25 && big) ? 'bearStrong' : 'bear';
    var inside = false, outside = false;
    if (p) {
      inside = b.h <= p.h && b.l >= p.l;
      outside = !inside && b.h >= p.h && b.l <= p.l && (b.h > p.h || b.l < p.l);
    }
    return {
      range: range, body: body, bodyPct: bodyPct, closePos: closePos, dir: dir, kind: kind,
      upTail: b.h - Math.max(b.o, b.c), loTail: Math.min(b.o, b.c) - b.l,
      inside: inside, outside: outside
    };
  };

  /* 数K线。
   * H 计数 (看多的入场点): 行情从腿部高点回落后, 每出现一次「这根的高点 > 前一根的高点」记一次: H1, H2, H3…
   *   只要创出近 look 根的新高, 说明回调结束, 计数清零。
   * L 计数 (看空的入场点) 完全对称。
   * 返回 { H: [0|1|2|3|4…], L: [...] }, 0 表示这根没有标记。 */
  TA.counts = function (bars, look) {
    look = look || 20;
    var n = bars.length, H = new Array(n).fill(0), L = new Array(n).fill(0);
    var hc = 0, hPull = false, lc = 0, lPull = false;
    for (var i = 1; i < n; i++) {
      var b = bars[i], p = bars[i - 1];
      var hh = -Infinity, ll = Infinity;
      for (var j = Math.max(0, i - look); j < i; j++) { if (bars[j].h > hh) hh = bars[j].h; if (bars[j].l < ll) ll = bars[j].l; }

      if (b.h > p.h && hPull) { hc++; H[i] = hc; hPull = false; }
      if (b.h >= hh) { hc = 0; hPull = false; }          // 新高: 回调结束
      else if (b.h <= p.h) hPull = true;                  // 高点没有抬高: 处在回调里

      if (b.l < p.l && lPull) { lc++; L[i] = lc; lPull = false; }
      if (b.l <= ll) { lc = 0; lPull = false; }
      else if (b.l >= p.l) lPull = true;
    }
    return { H: H, L: L };
  };

  /* 摆动高低点: 左右各 k 根都没有超过它 */
  TA.swings = function (bars, k) {
    k = k || 3;
    var out = [];
    for (var i = k; i < bars.length - k; i++) {
      var hi = true, lo = true;
      for (var j = i - k; j <= i + k; j++) {
        if (j === i) continue;
        if (bars[j].h >= bars[i].h) hi = false;
        if (bars[j].l <= bars[i].l) lo = false;
      }
      if (hi) out.push({ i: i, type: 'H', p: bars[i].h });
      if (lo) out.push({ i: i, type: 'L', p: bars[i].l });
    }
    return out;
  };

  /* 第 i 根收盘时的大方向: 'up' | 'down' | 'flat'。用均线斜率 + 收盘在均线哪一侧, 很粗, 只用于统计「顺势/逆势」。 */
  TA.context = function (bars, ema, avg, i) {
    if (i < 10) return 'flat';
    var a = avg[i] || 1;
    var slope = (ema[i] - ema[i - 8]) / a;
    if (slope > 0.35 && bars[i].c > ema[i]) return 'up';
    if (slope < -0.35 && bars[i].c < ema[i]) return 'down';
    return 'flat';
  };

  /* 交易日切分: [{s, e}] (e 不含)。t 是「当地时间分钟数」, 换日就是 floor(t/1440) 变了。 */
  TA.days = function (bars) {
    var out = [], s = 0;
    for (var i = 1; i <= bars.length; i++) {
      if (i === bars.length || Math.floor(bars[i].t / 1440) !== Math.floor(bars[i - 1].t / 1440)) {
        out.push({ s: s, e: i });
        s = i;
      }
    }
    return out;
  };

  /* 每根K线在当天的序号 (从 1 开始)。Brooks 习惯用「第几根」来称呼K线。 */
  TA.barNumbers = function (bars) {
    var out = new Array(bars.length), n = 0;
    for (var i = 0; i < bars.length; i++) {
      if (i === 0 || Math.floor(bars[i].t / 1440) !== Math.floor(bars[i - 1].t / 1440)) n = 0;
      out[i] = ++n;
    }
    return out;
  };

  /* 合成更大的周期: 每 k 根并成一根; byDay 时不跨交易日 */
  TA.aggregate = function (bars, k, byDay) {
    var out = [], cur = null, cnt = 0;
    for (var i = 0; i < bars.length; i++) {
      var b = bars[i];
      var newDay = byDay && i > 0 && Math.floor(b.t / 1440) !== Math.floor(bars[i - 1].t / 1440);
      if (!cur || cnt === k || newDay) {
        cur = { t: b.t, o: b.o, h: b.h, l: b.l, c: b.c };
        out.push(cur); cnt = 1;
      } else {
        if (b.h > cur.h) cur.h = b.h;
        if (b.l < cur.l) cur.l = b.l;
        cur.c = b.c; cnt++;
      }
    }
    return out;
  };
})(typeof window !== 'undefined' ? window : globalThis);
