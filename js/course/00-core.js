/* K线道场 — 课程目录
 * 内容是对 Al Brooks 价格行为方法的学习整理 (用自己的话重新讲一遍), 不是官方教材, 也不构成投资建议。
 * 文中的百分比都是 Brooks 常用的经验性估计, 帮助建立「概率感」, 不是精确统计。
 *
 * 一个单元:
 *   { id, t: 标题, d: 一句话简介,
 *     cards: [{ h: 小标题, p: 正文, fig: 示意图 | figs: [示意图…] }],     // 示意图写法见 js/fig.js
 *     keys:  ['要点', …],
 *     terms: [['English term', '中文', '解释'], …],                       // 进入「复习」的术语卡
 *     quiz:  [{ q: 题目, o: [选项…], a: 正确选项序号, w: 解析, fig }] } */
(function (root) {
  var PA = root.PA = root.PA || {};
  var C = PA.course = { stages: [] };
  var byId = {};

  C.add = function (stage) {
    C.stages.push(stage);
    stage.units.forEach(function (u, i) { u.stage = stage.id; u.no = i + 1; byId[u.id] = u; });
  };
  C.unit = function (id) { return byId[id] || null; };
  C.stage = function (id) { for (var i = 0; i < C.stages.length; i++) if (C.stages[i].id === id) return C.stages[i]; return null; };
  C.all = function () {
    var out = [];
    C.stages.forEach(function (s) { s.units.forEach(function (u) { out.push(u); }); });
    return out;
  };
  C.next = function (id) {
    var all = C.all();
    for (var i = 0; i < all.length - 1; i++) if (all[i].id === id) return all[i + 1];
    return null;
  };

  /* 模拟交易里给每笔交易贴的「形态标签」, 之后可以按标签看哪种形态做得好 */
  C.TAGS = ['H2/L2', '均线回调', '楔形', '双顶/双底', '突破', '突破回调', '区间高抛低吸', '失败突破', '主要趋势反转', '高潮反转', '其他'];
})(typeof window !== 'undefined' ? window : globalThis);
