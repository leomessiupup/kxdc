/* K线道场 — 合成行情
 * 按「市场周期」造K线: 急速(突破) → 通道 → 交易区间 → 再突破或反转。
 * 每根K线内部走 20 小步随机游走, 所以影线、实体都是自然长出来的。
 * 因为是我们自己造的, 每根K线处在哪个阶段是「已知答案」, 可以用来出题。 */
(function (root) {
  var PA = root.PA = root.PA || {};
  var G = PA.gen = {};

  G.REGIMES = ['spikeUp', 'chanUp', 'range', 'chanDown', 'spikeDown', 'tight'];
  G.REGIME_ZH = { spikeUp: '多头急速（突破）', chanUp: '多头通道', range: '交易区间', chanDown: '空头通道', spikeDown: '空头急速（突破）', tight: '窄幅区间' };

  /* 下一阶段的概率: 大体遵循 突破 → 通道 → 区间 的顺序 */
  var NEXT = {
    spikeUp: { chanUp: 60, range: 22, tight: 10, spikeDown: 8 },
    spikeDown: { chanDown: 60, range: 22, tight: 10, spikeUp: 8 },
    chanUp: { range: 45, spikeUp: 18, spikeDown: 17, tight: 10, chanDown: 10 },
    chanDown: { range: 45, spikeDown: 18, spikeUp: 17, tight: 10, chanUp: 10 },
    range: { spikeUp: 34, spikeDown: 34, chanUp: 11, chanDown: 11, tight: 10 },
    tight: { spikeUp: 40, spikeDown: 40, range: 20 }
  };
  var LEN = { spikeUp: [3, 7], spikeDown: [3, 7], chanUp: [16, 34], chanDown: [16, 34], range: [22, 40], tight: [8, 14] };

  /* opts: { n, seed, start, unit (一根普通K线的波动, 默认 2), tick (默认 0.25),
   *         plan: [['range', 30], ['spikeUp', 5], …]  指定剧本 (不指定就随机) }
   * 返回 { bars, regime: ['range', …] } */
  G.series = function (opts) {
    opts = opts || {};
    var rnd = PA.rng(opts.seed || 1);
    var unit = opts.unit || 2, tick = opts.tick || 0.25;
    var price = opts.start || 5000;
    var bars = [], regime = [];
    var t = opts.t0 || 0, dt = opts.tf || 5;
    var plan = opts.plan ? opts.plan.slice() : null;
    var want = opts.n || 200;
    var cur = null;

    function q(x) { return Math.round(x / tick) * tick; }

    function makeBar(drift, sigma) {
      var K = 20, p = price, hi = p, lo = p;
      // 偶尔带一点点跳空
      if (rnd() < 0.15) { p += rnd.gauss() * 0.12 * unit; }
      var o = q(p); p = o; hi = o; lo = o;
      for (var k = 0; k < K; k++) {
        p += (drift / K + sigma / Math.sqrt(K) * rnd.gauss()) * unit;
        if (p > hi) hi = p;
        if (p < lo) lo = p;
      }
      var c = q(p), h = q(hi), l = q(lo);
      if (h < Math.max(o, c)) h = Math.max(o, c);
      if (l > Math.min(o, c)) l = Math.min(o, c);
      if (h - l < tick) { h += tick; }
      price = c;
      bars.push({ t: t, o: o, h: h, l: l, c: c });
      t += dt;
    }

    function run(name, len) {
      var i, dir = (name === 'spikeUp' || name === 'chanUp') ? 1 : -1;
      if (name === 'spikeUp' || name === 'spikeDown') {
        for (i = 0; i < len; i++) { makeBar(dir * rnd.range(0.95, 1.6), 0.33); regime.push(name); }
      } else if (name === 'chanUp' || name === 'chanDown') {
        // 推进 2~5 根, 回调 1~3 根, 交替进行; 整体向 dir 方向爬
        i = 0;
        while (i < len) {
          var push = rnd.int(2, 5), pb = rnd.int(1, 3), k;
          for (k = 0; k < push && i < len; k++, i++) { makeBar(dir * rnd.range(0.3, 0.62), 0.5); regime.push(name); }
          for (k = 0; k < pb && i < len; k++, i++) { makeBar(-dir * rnd.range(0.12, 0.42), 0.48); regime.push(name); }
        }
      } else {
        // 区间: 在中枢上下 half 的范围内来回; 靠近边缘就被拉回来
        var half = (name === 'tight' ? rnd.range(1.0, 1.5) : rnd.range(3.2, 5)) * unit;
        var center = price + (name === 'tight' ? 0 : rnd.range(-0.4, 0.4) * half);
        var sig = name === 'tight' ? 0.42 : 0.62;
        var leg = rnd() < 0.5 ? 1 : -1;
        for (i = 0; i < len; i++) {
          var pos = (price - center) / half;             // -1 … +1
          if (pos > 0.75) leg = -1; else if (pos < -0.75) leg = 1; else if (rnd() < 0.12) leg = -leg;
          var d = leg * (name === 'tight' ? 0.12 : 0.34) - pos * (name === 'tight' ? 0.3 : 0.22);
          makeBar(d, sig);
          regime.push(name);
        }
      }
    }

    while (bars.length < want || (plan && plan.length)) {
      var name, len;
      if (plan) {
        if (!plan.length) break;
        var step = plan.shift(); name = step[0]; len = step[1];
      } else {
        name = cur ? rnd.weighted(NEXT[cur]) : rnd.pick(G.REGIMES);
        len = rnd.int(LEN[name][0], LEN[name][1]);
      }
      run(name, len);
      cur = name;
    }
    if (!opts.plan && bars.length > want) { bars.length = want; regime.length = want; }
    return { bars: bars, regime: regime };
  };

  /* 出「现在处在哪个阶段」的题: 前面随便走一段, 最后一段是指定的阶段。 */
  G.cycleCase = function (seed) {
    var rnd = PA.rng(seed);
    var kinds = ['spikeUp', 'chanUp', 'range', 'chanDown', 'spikeDown'];
    var ans = rnd.pick(kinds);
    var lead = { spikeUp: ['range', 'tight', 'chanDown'], spikeDown: ['range', 'tight', 'chanUp'], chanUp: ['spikeUp'], chanDown: ['spikeDown'], range: ['chanUp', 'chanDown', 'spikeUp', 'spikeDown'] }[ans];
    var before = rnd.pick(lead);
    var lastLen = { spikeUp: rnd.int(5, 7), spikeDown: rnd.int(5, 7), chanUp: rnd.int(22, 30), chanDown: rnd.int(22, 30), range: rnd.int(30, 40) }[ans];
    var plan = [[rnd.pick(['range', 'chanUp', 'chanDown']), rnd.int(14, 22)], [before, before.indexOf('spike') === 0 ? rnd.int(4, 6) : rnd.int(14, 24)], [ans, lastLen]];
    var s = G.series({ seed: seed * 7 + 3, plan: plan });
    return { bars: s.bars, regime: s.regime, answer: ans };
  };
})(typeof window !== 'undefined' ? window : globalThis);
