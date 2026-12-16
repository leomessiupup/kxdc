/* K线道场 — 课程示意图的「K线脚本」
 * 用一行文字画出一组K线, 再配上标注。写课程的时候不用手算 OHLC。
 *
 * 脚本: 用空格隔开, 每个词是一根K线, 开盘 = 上一根收盘。
 *   +2          阳线, 实体 2 个单位 (影线取默认的小值)
 *   -1.5        阴线
 *   +2:0.3:1    阳线, 上影线 0.3, 下影线 1
 *   0:1:1       十字星
 *   ^0.5+2      向上跳空 0.5 再走 +2;  v0.5-2 向下跳空
 *   +1*3        连续 3 根一样的
 *   +2#2.5      成交量是平常的 2.5 倍 (只要有一根写了 #, 图下方就会画出成交量; 没写的按K线大小估一个平常的量)
 *   -1@sig      给这根起名 sig, 标注里用名字引用 (也可以写 sig+1 表示它后面一根)
 *   |           竖线之前的K线只参与计算均线, 不显示
 *
 * 标注 (m: [...]):
 *   ['lab', 'sig', 'below', 'H2']                在K线上方/下方写字
 *   ['line', 'a.l', 'b.l', 'dash ext']           两点连线 (.h .l .o .c .m; 可加偏移 a.h+0.5)
 *   ['hl', 'a.h', 'a', 'end', '阻力', 颜色, 'below']  水平线段 (文字默认在线上方, 'below' 放到线下方, 'left' 靠左)
 *   ['zone', 'a', 'b', '交易区间']                竖向色带
 *   ['box', 'a', 'b', 'a.h', 'b.l', '文字']       矩形
 *   ['buy', 'x', '突破买入'] / ['sell', 'x', …]   入场箭头
 *   ['hi', 'x']                                   高亮某一根
 *   ['vol', 'x', '放量', 颜色]                     在成交量柱上方写字
 */
(function (root) {
  var PA = root.PA = root.PA || {};
  var F = PA.fig = {};

  var TOKEN = /^(?:([\^v])(\d*\.?\d+))?([+-]?\d*\.?\d+)(?::(\d*\.?\d+))?(?::(\d*\.?\d+))?(?:#(\d*\.?\d+))?(?:\*(\d+))?(?:@([\w-]+))?$/;

  F.build = function (spec) {
    var words = String(spec.s).trim().split(/\s+/);
    var all = [], names = {}, hidden = 0, price = spec.start || 100, hasVol = !!spec.vol;
    words.forEach(function (w) {
      if (w === '|') { hidden = all.length; return; }
      var m = TOKEN.exec(w);
      if (!m) throw new Error('K线脚本看不懂: "' + w + '"');
      var gap = m[1] ? (m[1] === '^' ? 1 : -1) * parseFloat(m[2]) : 0;
      var body = parseFloat(m[3]);
      var ab = Math.abs(body);
      var up = m[4] != null ? parseFloat(m[4]) : 0.12 * ab + 0.12;
      var lo = m[5] != null ? parseFloat(m[5]) : 0.12 * ab + 0.12;
      var vol = m[6] != null ? parseFloat(m[6]) : null;
      if (vol != null) hasVol = true;
      var rep = m[7] ? parseInt(m[7], 10) : 1;
      for (var r = 0; r < rep; r++) {
        var o = price + (r === 0 ? gap : 0), c = o + body;
        var bar = { t: all.length, o: r4(o), c: r4(c), h: r4(Math.max(o, c) + up), l: r4(Math.min(o, c) - lo) };
        bar.v0 = vol;
        if (m[8] && r === rep - 1) names[m[8]] = all.length;
        all.push(bar);
        price = c;
      }
    });
    if (hasVol) all.forEach(function (b) { b.v = b.v0 != null ? b.v0 : r4(0.55 + 0.22 * Math.min(2.5, b.h - b.l)); });
    all.forEach(function (b) { delete b.v0; });
    var emaAll = PA.ta.ema(all, 20);
    var bars = all.slice(hidden), ema = emaAll.slice(hidden);
    bars.forEach(function (b, i) { b.t = i; });
    for (var k in names) names[k] -= hidden;

    function idx(ref) {
      if (typeof ref === 'number') return ref;
      if (ref === 'end') return bars.length - 1;
      if (ref === 'start') return 0;
      var m = /^([A-Za-z_][\w-]*?)([+-]\d+)?$/.exec(ref);
      if (m && names[m[1]] != null) return names[m[1]] + (m[2] ? parseInt(m[2], 10) : 0);
      if (/^\d+$/.test(ref)) return parseInt(ref, 10);
      throw new Error('示意图里找不到K线 "' + ref + '"');
    }
    function point(ref) {
      if (typeof ref === 'number') return { i: null, p: ref };
      var m = /^(.+?)\.([hlocm])([+-]\d*\.?\d+)?$/.exec(ref);
      if (!m) throw new Error('示意图里的点写错了 "' + ref + '"');
      var i = idx(m[1]), b = bars[PA.clamp(i, 0, bars.length - 1)];
      var p = m[2] === 'm' ? (b.h + b.l) / 2 : b[m[2]];
      return { i: i, p: p + (m[3] ? parseFloat(m[3]) : 0) };
    }

    var marks = (spec.m || []).map(function (a) {
      var t = a[0];
      if (t === 'lab') return { t: 'lab', i: idx(a[1]), pos: a[2] || 'above', text: a[3], color: a[4] };
      if (t === 'line') {
        var p1 = point(a[1]), p2 = point(a[2]), fl = a[3] || '';
        return { t: 'line', i1: p1.i, p1: p1.p, i2: p2.i, p2: p2.p, dash: /dash/.test(fl), ext: /ext/.test(fl), color: a[4] };
      }
      if (t === 'hl') { var q = point(a[1]); return { t: 'hl', p: q.p, i1: idx(a[2]), i2: idx(a[3] == null ? 'end' : a[3]), text: a[4], color: a[5], dash: true, below: /below/.test(a[6] || ''), left: /left/.test(a[6] || '') }; }
      if (t === 'zone') return { t: 'zone', i1: idx(a[1]), i2: idx(a[2]), text: a[3], color: a[4] };
      if (t === 'box') return { t: 'box', i1: idx(a[1]), i2: idx(a[2]), p1: point(a[3]).p, p2: point(a[4]).p, text: a[5], color: a[6] };
      if (t === 'buy' || t === 'sell') return { t: t, i: idx(a[1]), text: a[2] };
      if (t === 'hi') return { t: 'hi', i: idx(a[1]) };
      if (t === 'vol') return { t: 'vol', i: idx(a[1]), text: a[2], color: a[3] };
      throw new Error('示意图里有不认识的标注 "' + t + '"');
    });
    return { bars: bars, ema: ema, marks: marks, showEma: !!spec.ema, names: names, hasVol: hasVol };
  };

  function r4(x) { return Math.round(x * 10000) / 10000; }
})(typeof window !== 'undefined' ? window : globalThis);
