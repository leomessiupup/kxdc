/* K线道场 — 模拟交易的撮合引擎 (纯逻辑, 不碰页面)
 *
 * 一次只持有一笔仓位; 每笔交易都必须带保护性止损 (这是 Brooks 最强调的纪律)。
 * 仓位按「固定风险」计算: 每笔亏到止损 = 账户的 riskPct%, 记作 1R。盈亏统一用 R 来衡量。
 *
 * 只有 OHLC, 不知道一根K线内部的真实走法, 所以约定一条路径:
 *   阳线: 开 → 低 → 高 → 收      阴线: 开 → 高 → 低 → 收
 * 沿着这条路径依次触发 挂单 / 止损 / 止盈。开盘跳空越过的价位按开盘价成交 (止损单吃亏, 限价单占便宜)。 */
(function (root) {
  var PA = root.PA = root.PA || {};
  var S = PA.sim = {};

  S.create = function (o) {
    var bars = o.bars;
    var st = {
      n: o.start,                 // 已经能看到的K线数量 (bars[0 .. n-1])
      start: o.start,
      end: Math.min(o.end == null ? bars.length : o.end, bars.length),
      tick: o.tick || 0.01,
      equity0: o.equity || 100000,
      equity: o.equity || 100000,
      riskPct: o.riskPct || 1,
      pos: null, pend: null, trades: [], seq: 0, done: false
    };
    var ema = PA.ta.ema(bars, 20), avg = PA.ta.avgRange(bars, 20);
    var E = { st: st, bars: bars, ema: ema, avg: avg };

    function last() { return bars[st.n - 1].c; }
    function q(x) { return PA.roundTo(x, st.tick); }

    function check(side, type, price, stop, target, ref) {
      var L = side === 'long';
      if (stop == null || isNaN(stop)) return '每笔交易都要先想好止损放哪里';
      if (type === 'stop' && (L ? price <= ref : price >= ref)) return L ? '突破买入价要高于现价' : '突破卖出价要低于现价';
      if (type === 'limit' && (L ? price >= ref : price <= ref)) return L ? '限价买入价要低于现价' : '限价卖出价要高于现价';
      if (L ? stop >= price : stop <= price) return L ? '做多的止损要在入场价下方' : '做空的止损要在入场价上方';
      if (target != null && (L ? target <= price : target >= price)) return L ? '做多的目标要在入场价上方' : '做空的目标要在入场价下方';
      return null;
    }

    function open(ord, price, i, events) {
      st.pos = {
        id: ++st.seq, side: ord.side, type: ord.type, tag: ord.tag || '', iEntry: i,
        entry: price, plan: ord.price, stop: ord.stop, stop0: ord.stop, target: ord.target == null ? null : ord.target, target0: ord.target == null ? null : ord.target,
        qty: ord.qty, riskAmt: ord.riskAmt, hi: price, lo: price,
        ctx: ctxOf(ord.side, Math.max(0, ord.type === 'market' ? i : i - 1))
      };
      st.pend = null;
      events.push({ type: 'fill', side: ord.side, price: price, i: i });
    }
    function ctxOf(side, i) {
      var c = PA.ta.context(bars, ema, avg, i);
      if (c === 'flat') return 'flat';
      return (c === 'up') === (side === 'long') ? 'with' : 'against';
    }
    function exit(price, i, reason, events) {
      var p = st.pos, dir = p.side === 'long' ? 1 : -1;
      var pnl = (price - p.entry) * dir * p.qty;
      var unitRisk = p.riskAmt / p.qty;
      var tr = {
        id: p.id, side: p.side, type: p.type, tag: p.tag, ctx: p.ctx, iEntry: p.iEntry, iExit: i,
        entry: p.entry, exit: price, stop0: p.stop0, target0: p.target0, qty: p.qty, riskAmt: p.riskAmt,
        pnl: pnl, r: pnl / p.riskAmt, reason: reason,
        mfe: (dir > 0 ? p.hi - p.entry : p.entry - p.lo) / unitRisk,
        mae: (dir > 0 ? p.entry - p.lo : p.hi - p.entry) / unitRisk
      };
      st.equity += pnl;
      st.trades.push(tr);
      st.pos = null;
      events.push({ type: 'exit', trade: tr });
    }
    function touch(price) {
      var p = st.pos;
      if (!p) return;
      if (price > p.hi) p.hi = price;
      if (price < p.lo) p.lo = price;
    }

    /* 从 cur 走到 b 的路上, 最先碰到的那个触发点 */
    function nextEvent(cur, b) {
      var up = b > cur, p = st.pos, o = st.pend;
      if (p) {
        var L = p.side === 'long';
        // 已经在止损/目标之外 (跳空成交后可能出现): 立刻处理
        if (L ? cur <= p.stop : cur >= p.stop) return { kind: 'stop', price: cur };
        if (p.target != null && (L ? cur >= p.target : cur <= p.target)) return { kind: 'target', price: cur };
        if (L) {
          if (!up && b <= p.stop) return { kind: 'stop', price: p.stop };
          if (up && p.target != null && b >= p.target) return { kind: 'target', price: p.target };
        } else {
          if (up && b >= p.stop) return { kind: 'stop', price: p.stop };
          if (!up && p.target != null && b <= p.target) return { kind: 'target', price: p.target };
        }
        return null;
      }
      if (o) {
        var buy = o.side === 'long';
        var wantUp = (o.type === 'stop') === buy;       // 买入突破单/卖出限价单 在上方; 卖出突破单/买入限价单 在下方
        if (wantUp && up && cur < o.price && b >= o.price) return { kind: 'entry', price: o.price };
        if (!wantUp && !up && cur > o.price && b <= o.price) return { kind: 'entry', price: o.price };
      }
      return null;
    }
    function travel(a, b, gap, i, events) {
      var cur = a, guard = 0;
      while (guard++ < 8) {
        var ev = nextEvent(cur, b);
        if (!ev) break;
        var px = gap ? b : ev.price;
        if (ev.kind === 'entry') open(st.pend, px, i, events);
        else exit(px, i, ev.kind, events);
        cur = gap ? b : ev.price;
        if (gap) break;       // 跳空只成交一次, 剩下的交给K线内部的路径
      }
      touch(b);
    }

    /* 下单。ord: { side:'long'|'short', type:'stop'|'limit'|'market', price, stop, target, tag, oneBar } */
    E.place = function (ord) {
      if (st.done) return { ok: false, msg: '这一局已经结束' };
      if (st.pos) return { ok: false, msg: '已有持仓, 先平仓再开新仓' };
      var ref = last();
      var price = ord.type === 'market' ? ref : q(ord.price);
      var stop = ord.stop == null ? null : q(ord.stop), target = ord.target == null ? null : q(ord.target);
      var err = check(ord.side, ord.type, price, stop, target, ref);
      if (err) return { ok: false, msg: err };
      var riskAmt = st.equity * st.riskPct / 100;
      var full = { side: ord.side, type: ord.type, price: price, stop: stop, target: target, tag: ord.tag || '', oneBar: !!ord.oneBar, riskAmt: riskAmt, qty: riskAmt / Math.abs(price - stop), iPlaced: st.n - 1 };
      if (ord.type === 'market') {
        var ev = [];
        open(full, price, st.n - 1, ev);
        return { ok: true, events: ev };
      }
      st.pend = full;
      return { ok: true, events: [] };
    };

    /* 改单: 挂单可改 price/stop/target; 持仓可改 stop/target */
    E.modify = function (ch) {
      var ref = last();
      if (st.pos) {
        var p = st.pos, L = p.side === 'long';
        var stop = ch.stop != null ? q(ch.stop) : p.stop;
        var target = ch.target === null ? null : (ch.target != null ? q(ch.target) : p.target);
        if (L ? stop >= ref : stop <= ref) return { ok: false, msg: '止损不能越过现价 (那等于直接平仓)' };
        if (target != null && (L ? target <= ref : target >= ref)) return { ok: false, msg: '目标不能越过现价' };
        p.stop = stop; p.target = target;
        return { ok: true };
      }
      if (st.pend) {
        var o = st.pend;
        var price = ch.price != null ? q(ch.price) : o.price;
        var s2 = ch.stop != null ? q(ch.stop) : o.stop;
        var t2 = ch.target === null ? null : (ch.target != null ? q(ch.target) : o.target);
        var err = check(o.side, o.type, price, s2, t2, ref);
        if (err) return { ok: false, msg: err };
        o.price = price; o.stop = s2; o.target = t2;
        o.qty = o.riskAmt / Math.abs(price - s2);
        return { ok: true };
      }
      return { ok: false, msg: '没有可以修改的订单' };
    };

    E.cancel = function () { var had = !!st.pend; st.pend = null; return had; };

    E.close = function (reason) {
      if (!st.pos) return [];
      var ev = [];
      exit(last(), st.n - 1, reason || 'manual', ev);
      return ev;
    };

    /* 走一根K线 */
    E.step = function () {
      var events = [];
      if (st.done) return events;
      if (st.n >= st.end) { finish(events); return events; }
      var i = st.n, b = bars[i], prev = bars[i - 1].c;
      st.n++;
      var hadPend = st.pend;
      travel(prev, b.o, true, i, events);
      var pts = b.c >= b.o ? [b.o, b.l, b.h, b.c] : [b.o, b.h, b.l, b.c];
      for (var k = 0; k < 3; k++) travel(pts[k], pts[k + 1], false, i, events);
      if (st.pend && st.pend === hadPend && st.pend.oneBar) { st.pend = null; events.push({ type: 'expired' }); }
      if (st.n >= st.end) finish(events);
      return events;
    };
    function finish(events) {
      if (st.done) return;
      if (st.pos) exit(last(), st.n - 1, 'end', events);
      st.pend = null;
      st.done = true;
      events.push({ type: 'end' });
    }
    E.finish = function () { var ev = []; finish(ev); return ev; };

    /* 浮动盈亏 (R) */
    E.openR = function () {
      var p = st.pos;
      if (!p) return 0;
      return (last() - p.entry) * (p.side === 'long' ? 1 : -1) * p.qty / p.riskAmt;
    };
    E.last = last;

    E.snapshot = function () { return JSON.parse(JSON.stringify(st)); };
    E.restore = function (snap) { for (var k in snap) st[k] = snap[k]; };
    return E;
  };

  /* 一组交易的统计 */
  S.stats = function (trades) {
    var n = trades.length, wins = 0, sumR = 0, sumWin = 0, sumLoss = 0, losses = 0;
    var peak = 0, cum = 0, dd = 0, streak = 0, worstStreak = 0;
    trades.forEach(function (t) {
      sumR += t.r;
      if (t.r > 0.0001) { wins++; sumWin += t.r; streak = 0; }
      else if (t.r < -0.0001) { losses++; sumLoss += -t.r; streak++; if (streak > worstStreak) worstStreak = streak; }
      cum += t.r;
      if (cum > peak) peak = cum;
      if (peak - cum > dd) dd = peak - cum;
    });
    return {
      n: n, wins: wins, losses: losses,
      winRate: n ? wins / n : NaN,
      sumR: sumR, avgR: n ? sumR / n : NaN,
      avgWin: wins ? sumWin / wins : NaN, avgLoss: losses ? sumLoss / losses : NaN,
      pf: sumLoss > 0 ? sumWin / sumLoss : (sumWin > 0 ? Infinity : NaN),
      maxDD: dd, worstStreak: worstStreak
    };
  };

  /* 按某个字段分组统计: S.groupStats(trades, 'tag') → [{key, stats}] */
  S.groupStats = function (trades, field) {
    var map = {}, order = [];
    trades.forEach(function (t) {
      var k = t[field] || '';
      if (!map[k]) { map[k] = []; order.push(k); }
      map[k].push(t);
    });
    return order.map(function (k) { return { key: k, stats: S.stats(map[k]) }; });
  };

  /* 「看图决策」的标准答案: 以第 i 根为信号K线, 下一根突破 1 跳入场, 止损在信号K线另一端外 1 跳,
   * 目标 rr 倍风险, 最多拿 maxBars 根。返回 { filled, r, reason, iExit } */
  S.evalSetup = function (bars, i, side, tick, rr, maxBars) {
    var sig = bars[i], L = side === 'long';
    var entry = PA.roundTo(L ? sig.h + tick : sig.l - tick, tick);
    var stop = PA.roundTo(L ? sig.l - tick : sig.h + tick, tick);
    var risk = Math.abs(entry - stop);
    var E = S.create({ bars: bars, start: i + 1, end: Math.min(bars.length, i + 1 + (maxBars || 20)), tick: tick });
    var res = E.place({ side: side, type: 'stop', price: entry, stop: stop, target: L ? entry + rr * risk : entry - rr * risk, oneBar: true });
    if (!res.ok) return { filled: false, r: 0, reason: 'invalid' };
    while (!E.st.done) {
      var ev = E.step();
      for (var k = 0; k < ev.length; k++) if (ev[k].type === 'expired') return { filled: false, r: 0, reason: 'expired' };
      if (E.st.trades.length) break;
    }
    var t = E.st.trades[0];
    if (!t) return { filled: false, r: 0, reason: 'expired' };
    return { filled: true, r: t.r, reason: t.reason, iEntry: t.iEntry, iExit: t.iExit, entry: t.entry, exit: t.exit, stop: stop, target: t.target0 };
  };
})(typeof window !== 'undefined' ? window : globalThis);
