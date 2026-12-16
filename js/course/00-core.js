/* K线道场 — 课程目录
 * 两条课程线 (track):
 *   pa  — Al Brooks 价格行为 (10-s1 … 80-s8)
 *   smc — ICT / SMC 聪明钱概念 (90-smc1 … 93-smc4)
 * 内容都是学习整理 (用自己的话重新讲一遍), 不是官方教材, 也不构成投资建议。
 * 文中的百分比都是经验性估计, 帮助建立「概率感」, 不是精确统计。
 *
 * 一个阶段: { id, track (不写 = 'pa'), no: 阶段序号, title, sub, units: [...] }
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

  C.TRACKS = [
    { id: 'pa', name: '价格行为', by: 'Al Brooks', sub: '只看K线和一条均线：趋势、区间、突破、反转' },
    { id: 'smc', name: 'ICT / SMC', by: '聪明钱概念', sub: '流动性、市场结构、缺口与订单块、交易时段' },
    { id: 'wy', name: '威科夫', by: 'Wyckoff 量价', sub: '供求与成交量、吸筹与派发、弹簧与回踩' },
    { id: 'sys', name: '交易体系', by: '跨流派的基本功', sub: '期望值与样本量、交易计划、日志、纪律：不属于任何一派，但每一派都离不开' }
  ];
  C.track = function (id) { for (var i = 0; i < C.TRACKS.length; i++) if (C.TRACKS[i].id === id) return C.TRACKS[i]; return C.TRACKS[0]; };

  C.add = function (stage) {
    stage.track = stage.track || 'pa';
    C.stages.push(stage);
    stage.units.forEach(function (u, i) { u.stage = stage.id; u.track = stage.track; u.no = i + 1; byId[u.id] = u; });
  };
  /* 某条课程线的阶段 / 单元; 不传 = 全部 */
  C.stagesOf = function (track) { return C.stages.filter(function (s) { return !track || s.track === track; }); };
  C.unit = function (id) { return byId[id] || null; };
  C.stage = function (id) { for (var i = 0; i < C.stages.length; i++) if (C.stages[i].id === id) return C.stages[i]; return null; };
  C.all = function (track) {
    var out = [];
    C.stagesOf(track).forEach(function (s) { s.units.forEach(function (u) { out.push(u); }); });
    return out;
  };
  /* 阶段的完整叫法: 「第三阶段」, 非主线的前面带上课程线的名字 */
  C.stageLabel = function (st) { return (st.track === 'pa' ? '' : C.track(st.track).name + ' · ') + '第' + st.no + '阶段'; };
  /* 同一条课程线里的下一课 */
  C.next = function (id) {
    var all = C.all(byId[id] ? byId[id].track : null);
    for (var i = 0; i < all.length - 1; i++) if (all[i].id === id) return all[i + 1];
    return null;
  };

  /* 模拟交易里给每笔交易贴的「形态标签」, 之后可以按标签看哪种形态做得好 */
  C.TAGS = ['H2/L2', '均线回调', '楔形', '双顶/双底', '突破', '突破回调', '区间高抛低吸', '失败突破', '主要趋势反转', '高潮反转', '流动性扫荡', 'FVG 回踩', '订单块', '弹簧 / 上冲回落', '回踩 LPS', '其他'];
})(typeof window !== 'undefined' ? window : globalThis);
