/* K线道场 — 存档 (全部保存在本机浏览器的 localStorage, 不联网、不上传) */
(function () {
  var PA = window.PA;
  var KEY = 'kxdc.v1';
  var mem = null;

  var DEFAULTS = {
    theme: 'auto',        // auto | light | dark
    upColor: 'green',     // green = 绿涨红跌 (国际惯例, Brooks 教材同款) | red = 红涨绿跌 (A股习惯)
    equity: 100000,       // 模拟账户初始资金
    riskPct: 1,           // 每笔交易的风险 = 账户的百分之几 (= 1R)
    target: 2,            // 默认止盈目标 (几倍 R); 0 = 不设
    stopMode: 'bar',      // bar = 信号K线另一端外 1 跳 | atr1 | atr2
    oneBar: true,         // 挂单只管下一根K线, 没成交自动撤
    showEma: true, showNums: true, showCounts: false,
    hideDate: true,       // 回放时隐藏日期, 结束后揭晓
    segLen: 120,          // 连续行情每局走多少根
    track: 'pa',          // 学习页当前显示的课程线: pa | smc | wy | sys
    pos: null             // 仓位计算页上次填的内容 (市场、品种、本金、杠杆、价格…)
  };

  function blank() {
    return { v: 1, settings: {}, units: {}, srs: {}, xp: 0, streak: { last: '', n: 0 }, log: {}, drills: {}, sim: { sessions: [], cur: null }, journal: [] };
  }
  function load() {
    if (mem) return mem;
    try {
      var raw = window.localStorage.getItem(KEY);
      mem = raw ? JSON.parse(raw) : blank();
    } catch (e) { mem = blank(); }
    if (!mem || typeof mem !== 'object') mem = blank();
    var b = blank();
    for (var k in b) if (mem[k] == null) mem[k] = b[k];
    if (!mem.sim.sessions) mem.sim.sessions = [];
    if (!Array.isArray(mem.journal)) mem.journal = [];
    return mem;
  }
  var timer = null;
  function save() {
    if (timer) return;
    timer = setTimeout(saveNow, 80);
  }
  function saveNow() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!mem) return;
    try { window.localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) { /* 存储不可用 (隐私模式等): 只保留在内存 */ }
  }
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', function () { if (document.hidden) saveNow(); });

  var S = PA.store = {};
  S.state = load;
  S.save = save;
  S.saveNow = saveNow;

  S.get = function (k) { var s = load().settings; return s[k] == null ? DEFAULTS[k] : s[k]; };
  S.set = function (k, v) { load().settings[k] = v; save(); };

  /* ---------- 每日记录、连续天数、经验 ---------- */
  function touchDay() {
    var st = load(), today = PA.today();
    if (st.streak.last !== today) {
      var y = new Date(); y.setDate(y.getDate() - 1);
      st.streak.n = st.streak.last === PA.today(y) ? st.streak.n + 1 : 1;
      st.streak.last = today;
    }
    if (!st.log[today]) st.log[today] = { xp: 0, quiz: 0, drill: 0, trades: 0, review: 0 };
    return st.log[today];
  }
  S.addXP = function (n, kind, count) {
    var st = load(), day = touchDay();
    st.xp += n; day.xp += n;
    if (kind) day[kind] = (day[kind] || 0) + (count == null ? 1 : count);
    save();
  };
  S.streak = function () {
    var st = load(), today = PA.today(), y = new Date(); y.setDate(y.getDate() - 1);
    if (st.streak.last === today || st.streak.last === PA.today(y)) return st.streak.n;
    return 0;
  };
  S.todayLog = function () { return load().log[PA.today()] || { xp: 0, quiz: 0, drill: 0, trades: 0, review: 0 }; };
  var RANKS = [[0, '门外汉'], [60, '看图学徒'], [200, '数K线的人'], [450, '读图者'], [800, '区间猎手'], [1300, '趋势行者'], [2000, '价格行为交易者'], [3200, '道场常客'], [5000, '裸K老手']];
  S.rank = function () {
    var xp = load().xp, cur = RANKS[0], next = null;
    for (var i = 0; i < RANKS.length; i++) { if (xp >= RANKS[i][0]) { cur = RANKS[i]; next = RANKS[i + 1] || null; } }
    return { xp: xp, title: cur[1], base: cur[0], next: next ? next[0] : null, nextTitle: next ? next[1] : null };
  };

  /* ---------- 课程进度 ---------- */
  S.unit = function (id) { return load().units[id] || null; };
  S.markRead = function (id) {
    var st = load(), u = st.units[id] || (st.units[id] = { read: 0, stars: 0, best: 0, tries: 0 });
    if (!u.read) { u.read = 1; S.addXP(10); }
    u.last = Date.now();
    save();
  };
  S.quizDone = function (id, right, total, wrongIdx) {
    var st = load(), u = st.units[id] || (st.units[id] = { read: 1, stars: 0, best: 0, tries: 0 });
    var pct = total ? right / total : 0;
    var stars = pct >= 0.999 ? 3 : pct >= 0.66 ? 2 : pct >= 0.33 ? 1 : 0;
    u.tries++; u.last = Date.now();
    if (stars > u.stars) u.stars = stars;
    if (pct > u.best) u.best = pct;
    // 做错的题进复习队列
    (wrongIdx || []).forEach(function (i) { S.srsAdd('q:' + id + ':' + i, true); });
    S.addXP(right * 5 + (stars === 3 ? 10 : 0), 'quiz', total);
    save();
    return stars;
  };

  /* ---------- 间隔复习: 第 1、2、4、7、15、30、60 天各复习一次 ---------- */
  var GAPS = [1, 2, 4, 7, 15, 30, 60];
  S.srsAdd = function (key, soon) {
    var st = load();
    if (st.srs[key]) { if (soon) { st.srs[key].lv = 0; st.srs[key].due = PA.dayNo(); } }
    else st.srs[key] = { lv: 0, due: PA.dayNo() + (soon ? 0 : 1), n: 0 };
    save();
  };
  S.srsDue = function () {
    var st = load(), today = PA.dayNo(), out = [];
    for (var k in st.srs) if (st.srs[k].due <= today) out.push(k);
    return out;
  };
  S.srsCount = function () { return Object.keys(load().srs).length; };
  /* grade: 2 记得 / 1 模糊 / 0 忘了 */
  S.srsGrade = function (key, grade) {
    var it = load().srs[key];
    if (!it) return;
    it.n++;
    if (grade === 2) it.lv = Math.min(it.lv + 1, GAPS.length - 1);
    else if (grade === 0) it.lv = 0;
    it.due = PA.dayNo() + (grade === 2 ? GAPS[it.lv] : 1);
    save();
  };
  S.srsItem = function (key) { return load().srs[key]; };

  /* ---------- 专项训练 ---------- */
  S.drill = function (id) { return load().drills[id] || { plays: 0, best: 0, sum: 0, total: 0 }; };
  S.drillDone = function (id, score, total, xp) {
    var st = load(), d = st.drills[id] || (st.drills[id] = { plays: 0, best: 0, sum: 0, total: 0 });
    d.plays++; d.sum += score; d.total += total; d.last = Date.now();
    var pct = total ? score / total : 0;
    if (pct > d.best) d.best = pct;
    S.addXP(xp == null ? Math.max(0, Math.round(score * 3)) : xp, 'drill', total);
    save();
  };

  /* ---------- 模拟交易 ---------- */
  S.sessions = function () { return load().sim.sessions; };
  S.addSession = function (ses) {
    var st = load();
    st.sim.sessions.push(ses);
    if (st.sim.sessions.length > 400) st.sim.sessions.splice(0, st.sim.sessions.length - 400);
    st.sim.cur = null;
    S.addXP(10 + Math.min(20, ses.trades.length * 2), 'trades', ses.trades.length);
    saveNow();
  };
  S.allTrades = function () {
    var out = [];
    load().sim.sessions.forEach(function (s) { s.trades.forEach(function (t) { out.push(t); }); });
    return out;
  };
  S.cur = function () { return load().sim.cur; };
  S.setCur = function (c) { load().sim.cur = c; save(); };

  /* ---------- 交易日志 (实盘或模拟盘手动记的每一笔) ----------
   * { id, at, name, side, entry, stop, target, qty, unit, tag, note, status: 'open' | 'closed',
   *   exit, closedAt, r, plan: true | false, review } */
  S.journal = function () { return load().journal; };
  S.journalAdd = function (t) {
    var list = load().journal;
    t.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    t.at = Date.now();
    t.status = 'open';
    t.side = PA.pos.tradeSide(t.entry, t.stop);
    list.push(t);
    if (list.length > 3000) list.splice(0, list.length - 3000);
    saveNow();
    return t;
  };
  S.journalClose = function (id, exit, plan, review) {
    var t = load().journal.filter(function (x) { return x.id === id; })[0];
    if (!t) return null;
    t.status = 'closed'; t.exit = exit; t.closedAt = Date.now();
    t.r = Math.round(PA.pos.tradeR(t.entry, t.stop, exit) * 1000) / 1000;
    t.plan = plan !== false; t.review = review || '';
    saveNow();
    return t;
  };
  S.journalRemove = function (id) {
    var st = load();
    st.journal = st.journal.filter(function (x) { return x.id !== id; });
    saveNow();
  };

  /* ---------- 备份 / 恢复 / 清空 ---------- */
  S.exportJSON = function () { saveNow(); return JSON.stringify(load()); };
  S.importJSON = function (text) {
    var obj = JSON.parse(text);
    if (!obj || typeof obj !== 'object' || obj.v !== 1 || !obj.units || !obj.sim) throw new Error('这不是 K线道场 的备份文件');
    mem = obj; load(); saveNow();
  };
  S.reset = function () { mem = blank(); saveNow(); };
})();
