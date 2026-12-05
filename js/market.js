/* K线道场 — 行情数据: 内置历史数据 (按需加载)、合成行情、用户导入的 CSV */
(function (root) {
  var PA = root.PA = root.PA || {};
  var M = PA.market = PA.market || {};
  var cache = {}, waiting = {}, userSets = null;

  M.index = [];
  M.setIndex = function (list) { M.index = list; };

  M.decode = function (set) {
    var k = Math.pow(10, set.digits), d = set.d, bars = [], t = 0;
    for (var i = 0; i < d.length; i += 5) {
      t += d[i];
      var o = d[i + 1];
      bars.push({ t: t, o: o / k, h: (o + d[i + 2]) / k, l: (o - d[i + 3]) / k, c: (o + d[i + 4]) / k });
    }
    return bars;
  };
  /* 数据文件加载后会调用这里 */
  M.put = function (set) {
    cache[set.id] = M.decode(set);
    if (waiting[set.id]) { waiting[set.id].forEach(function (f) { f(); }); delete waiting[set.id]; }
  };

  M.SYN = { id: 'syn', name: '合成行情', group: '合成', tf: 5, session: false, digits: 2, tick: 0.25, n: 0, syn: true };

  M.meta = function (id) {
    if (id === 'syn') return M.SYN;
    for (var i = 0; i < M.index.length; i++) if (M.index[i].id === id) return M.index[i];
    if (userSets) for (var j = 0; j < userSets.length; j++) if (userSets[j].meta.id === id) return userSets[j].meta;
    return null;
  };

  M.tfLabel = function (tf) {
    if (tf >= 10080) return '周线';
    if (tf >= 1440) return '日线';
    if (tf >= 60) return (tf / 60) + '小时';
    return tf + '分钟';
  };

  /* 取一个品种的K线。返回 Promise<{meta, bars}> */
  M.load = function (id, opt) {
    return new Promise(function (resolve, reject) {
      if (id === 'syn') {
        var seed = (opt && opt.seed) || Math.floor(Math.random() * 1e9);
        var s = PA.gen.series({ n: 900, seed: seed, t0: 0 });
        return resolve({ meta: Object.assign({}, M.SYN, { n: s.bars.length, seed: seed }), bars: s.bars, regime: s.regime });
      }
      var meta = M.meta(id);
      if (!meta) return reject(new Error('没有这个品种: ' + id));
      if (meta.user) {
        return M.userSets().then(function (list) {
          var hit = list.filter(function (x) { return x.meta.id === id; })[0];
          if (hit) resolve({ meta: hit.meta, bars: hit.bars }); else reject(new Error('导入的数据找不到了'));
        });
      }
      if (cache[id]) return resolve({ meta: meta, bars: cache[id] });
      (waiting[id] = waiting[id] || []).push(function () { resolve({ meta: meta, bars: cache[id] }); });
      if (waiting[id].length > 1) return;
      var sc = document.createElement('script');
      sc.src = 'js/data/market/' + id + '.js';
      sc.onerror = function () { delete waiting[id]; reject(new Error('行情文件加载失败: ' + id)); };
      document.head.appendChild(sc);
    });
  };

  /* ---------- 导入 CSV ---------- */
  /* 认识常见的导出格式: TradingView (time,open,high,low,close)、通达信/同花顺 (日期,开盘,最高,最低,收盘)、以及大多数行情软件。 */
  M.parseCSV = function (text, name) {
    var lines = String(text).replace(/^﻿/, '').split(/\r?\n/).filter(function (l) { return l.trim(); });
    if (lines.length < 30) throw new Error('数据太少，至少需要 30 行');
    var sep = lines[0].indexOf('\t') >= 0 ? '\t' : (lines[0].split(';').length > lines[0].split(',').length ? ';' : ',');
    var head = lines[0].split(sep).map(function (s) { return s.trim().toLowerCase().replace(/^"|"$/g, ''); });
    function find(keys) { for (var i = 0; i < head.length; i++) for (var k = 0; k < keys.length; k++) if (head[i] === keys[k] || head[i].indexOf(keys[k]) === 0) return i; return -1; }
    var ci = { t: find(['time', 'date', 'datetime', 'timestamp', '时间', '日期']), o: find(['open', '开盘', '开']), h: find(['high', '最高', '高']), l: find(['low', '最低', '低']), c: find(['close', '收盘', '收']) };
    var hasHead = ci.o >= 0 && ci.h >= 0 && ci.l >= 0 && ci.c >= 0;
    var ti2 = -1;
    if (!hasHead) { ci = { t: 0, o: 1, h: 2, l: 3, c: 4 }; }
    else if (ci.t < 0) throw new Error('找不到时间这一列（列名应为 time / date / 日期 / 时间）');
    else if (head[ci.t].indexOf('date') === 0 || head[ci.t] === '日期') { ti2 = head.indexOf('time'); if (ti2 < 0) ti2 = head.indexOf('时间'); if (ti2 === ci.t) ti2 = -1; }

    function parseTime(s) {
      s = s.trim().replace(/^"|"$/g, '');
      if (/^\d{9,10}$/.test(s)) return Math.floor(parseInt(s, 10) / 60);
      if (/^\d{12,13}$/.test(s)) return Math.floor(parseInt(s, 10) / 60000);
      var m = /^(\d{4})[-\/.]?(\d{1,2})[-\/.]?(\d{1,2})(?:[T\s,]+(\d{1,2}):?(\d{2})?)?/.exec(s);
      if (!m) return NaN;
      return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) / 60000);
    }
    var bars = [], digits = 0;
    for (var i = hasHead ? 1 : 0; i < lines.length; i++) {
      var f = lines[i].split(sep);
      if (f.length < 5) continue;
      var ts = f[ci.t] + (ti2 >= 0 ? ' ' + f[ti2] : '');
      var t = parseTime(ts), o = parseFloat(f[ci.o]), h = parseFloat(f[ci.h]), l = parseFloat(f[ci.l]), c = parseFloat(f[ci.c]);
      if (isNaN(t) || !(o > 0) || !(h > 0) || !(l > 0) || !(c > 0)) continue;
      if (bars.length < 300) [f[ci.o], f[ci.h], f[ci.l], f[ci.c]].forEach(function (x) { var d = (String(x).trim().split('.')[1] || '').replace(/0+$/, '').length; if (d > digits) digits = d; });
      bars.push({ t: t, o: o, h: Math.max(h, o, c), l: Math.min(l, o, c), c: c });
    }
    if (bars.length < 30) throw new Error('没能读出足够的K线，请检查文件格式（需要 时间、开、高、低、收 五列）');
    bars.sort(function (a, b) { return a.t - b.t; });
    var deltas = [];
    for (var j = 1; j < Math.min(bars.length, 400); j++) deltas.push(bars[j].t - bars[j - 1].t);
    deltas.sort(function (a, b) { return a - b; });
    var tf = Math.max(1, deltas[Math.floor(deltas.length / 2)]);
    if (tf >= 1440) { tf = tf >= 7 * 1440 ? 10080 : 1440; bars.forEach(function (b) { b.t = Math.floor(b.t / 1440) * 1440; }); }
    digits = Math.min(5, digits);
    var perDay = tf < 1440 ? 1440 / tf : 0, days = PA.ta.days(bars);
    var session = tf < 1440 && bars.length / days.length < perDay * 0.6;
    var pad = function (x) { return (x < 10 ? '0' : '') + x; };
    var ymd = function (t) { var d = new Date(t * 60000); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); };
    return {
      meta: { id: 'u' + Date.now().toString(36), name: name || '我的数据', group: '我导入的', tf: tf, session: session, digits: digits, tick: Math.pow(10, -digits), n: bars.length, from: ymd(bars[0].t), to: ymd(bars[bars.length - 1].t), user: true },
      bars: bars
    };
  };

  /* ---------- 用户数据存在 IndexedDB (localStorage 放不下) ---------- */
  function db() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') return reject(new Error('no idb'));
      var req = indexedDB.open('pa-market', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('sets', { keyPath: 'id' }); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  M.userSets = function () {
    if (userSets) return Promise.resolve(userSets);
    return db().then(function (d) {
      return new Promise(function (resolve) {
        var req = d.transaction('sets').objectStore('sets').getAll();
        req.onsuccess = function () { userSets = (req.result || []).map(function (x) { return { meta: x.meta, bars: x.bars }; }); resolve(userSets); };
        req.onerror = function () { userSets = []; resolve(userSets); };
      });
    }).catch(function () { userSets = userSets || []; return userSets; });
  };
  M.addUserSet = function (set) {
    return M.userSets().then(function (list) {
      list.push(set);
      return db().then(function (d) {
        return new Promise(function (resolve) {
          var tx = d.transaction('sets', 'readwrite');
          tx.objectStore('sets').put({ id: set.meta.id, meta: set.meta, bars: set.bars });
          tx.oncomplete = function () { resolve(set); };
          tx.onerror = function () { resolve(set); };
        });
      }).catch(function () { return set; });      // 存不进去也先留在内存里用
    });
  };
  M.removeUserSet = function (id) {
    return M.userSets().then(function (list) {
      for (var i = list.length - 1; i >= 0; i--) if (list[i].meta.id === id) list.splice(i, 1);
      return db().then(function (d) {
        return new Promise(function (resolve) {
          var tx = d.transaction('sets', 'readwrite');
          tx.objectStore('sets').delete(id);
          tx.oncomplete = resolve; tx.onerror = resolve;
        });
      }).catch(function () {});
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);
