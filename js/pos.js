/* K线道场 — 仓位计算 (纯计算, 浏览器和 Node 测试共用)
 *
 *   PA.pos.MARKETS                 市场类型 → 品种清单 (合约乘数、最小变动、默认保证金 / 杠杆、手续费)
 *   PA.pos.calc(input)             给定本金、风险、入场、止损 → 该开多少、占多少保证金、强平价在哪
 *   PA.pos.kelly(p, b)             凯利比例、期望、保本胜率
 *   PA.pos.growth(p, b, f)         每笔押 f 时的长期对数增长率
 *   PA.pos.runProb(q, k, n)        n 笔里至少出现一次连亏 k 笔的概率
 *   PA.pos.simulate({p, b, f, n})  蒙特卡洛: n 笔之后的资金分布和回撤
 *
 * 品种规格是写这段代码时的常见取值, 交易所和经纪商会调整, 页面上都可以改。保证金比例、手续费尤其如此。
 *
 * 统一的口径:
 *   mult   合约乘数: 数量为 1 时, 价格变动 1.0 对应的盈亏 (以报价货币计)
 *   unit   数量单位 (手 / 张 / BTC / 股)
 *   step   最小下单量, 也是数量的步长
 *   tick   最小变动价位
 *   inv    报价货币不是账户货币, 盈亏要除以价格换算 (美元/日元 这类「美元在前」的货币对)
 *   mode   'lev' 用杠杆倍数表达 (加密货币、外汇) | 'margin' 用保证金比例表达 (期货)
 *   lev    默认杠杆 (保证金比例 = 100 / lev)
 *   fee    手续费, 占成交额的百分比, 单边;  feeFix  每单位数量的固定手续费, 单边
 *   slip   点差 + 滑点, 来回合计, 单位是「跳」(tick)
 *   mmr    维持保证金率 % (用来估算逐仓强平价);  iso  有逐仓强平价的市场 (加密货币合约)
 *   px     [入场, 止损, 目标] 的示例价格, 只是为了打开就有数字可看 */
(function (root) {
  var PA = root.PA = root.PA || {};
  var P = PA.pos = {};

  function mk(base, list) {
    return list.map(function (r) {
      var o = {}, k;
      for (k in base) o[k] = base[k];
      for (k in r) o[k] = r[k];
      if (o.min == null) o.min = o.step;
      if (o.digits == null) o.digits = decimals(o.tick);
      return o;
    });
  }
  function decimals(x) {
    var s = String(x), i = s.indexOf('.');
    if (/e-/.test(s)) return parseInt(s.split('e-')[1], 10);
    return i < 0 ? 0 : s.length - i - 1;
  }
  P.decimals = decimals;

  var CRYPTO = { ccy: 'USDT', mode: 'lev', iso: true, lev: 10, maxLev: 125, mult: 1, fee: 0.05, feeFix: 0, slip: 0, mmr: 0.5 };
  var FX = { ccy: 'USD', mode: 'lev', lev: 100, maxLev: 500, mult: 100000, unit: '手', step: 0.01, tick: 0.0001, digits: 5, fee: 0, feeFix: 0, slip: 1, mmr: 0 };
  var CME = { ccy: 'USD', mode: 'margin', maxLev: 50, unit: '手', step: 1, fee: 0, slip: 0, mmr: 0 };
  var CN = { ccy: 'CNY', mode: 'margin', maxLev: 50, unit: '手', step: 1, fee: 0.01, feeFix: 0, slip: 0, mmr: 0 };

  P.MARKETS = [
    {
      id: 'crypto', name: '加密货币', sub: 'U 本位永续合约',
      note: '按 U 本位永续合约计算：数量以币为单位，盈亏以 USDT 结算。现货不带杠杆，把杠杆设为 1 即可。手续费默认按吃单 0.05%，资金费率没有计入。',
      items: mk(CRYPTO, [
        { id: 'btc', name: 'BTC/USDT 永续', unit: 'BTC', step: 0.001, tick: 0.1, mmr: 0.4, px: [44000, 43600, 45200] },
        { id: 'eth', name: 'ETH/USDT 永续', unit: 'ETH', step: 0.001, tick: 0.01, px: [1400, 1379, 1463] },
        { id: 'sol', name: 'SOL/USDT 永续', unit: 'SOL', step: 0.01, tick: 0.01, maxLev: 100, px: [80, 78.4, 84.8] },
        { id: 'bnb', name: 'BNB/USDT 永续', unit: 'BNB', step: 0.01, tick: 0.01, maxLev: 75, px: [600, 591, 627] },
        { id: 'xrp', name: 'XRP/USDT 永续', unit: 'XRP', step: 0.1, tick: 0.0001, maxLev: 75, px: [1.2, 1.176, 1.272] },
        { id: 'doge', name: 'DOGE/USDT 永续', unit: 'DOGE', step: 1, tick: 0.00001, maxLev: 75, px: [0.12, 0.1176, 0.1272] },
        { id: 'crypto-x', name: '其他币种（自定义）', unit: '币', step: 0.001, tick: 0.01, custom: true, px: [100, 98, 106] }
      ])
    },
    {
      id: 'fx', name: '外汇', sub: '保证金交易，1 标准手 = 10 万基础货币',
      note: '账户货币按美元计算；1 跳 = 1 个点（pip）。点差默认 1 个点，已计入成本。外汇保证金交易在中国大陆没有持牌的零售渠道，使用境外平台要自行评估平台风险。',
      items: mk(FX, [
        { id: 'eurusd', name: '欧元/美元 EURUSD', px: [1.0813, 1.0783, 1.0903] },
        { id: 'gbpusd', name: '英镑/美元 GBPUSD', px: [1.27, 1.2665, 1.2805] },
        { id: 'audusd', name: '澳元/美元 AUDUSD', px: [0.66, 0.6575, 0.6675] },
        { id: 'nzdusd', name: '纽元/美元 NZDUSD', px: [0.6, 0.5975, 0.6075] },
        { id: 'usdjpy', name: '美元/日元 USDJPY', inv: true, tick: 0.01, digits: 3, px: [150, 149.6, 151.2] },
        { id: 'usdchf', name: '美元/瑞郎 USDCHF', inv: true, px: [0.88, 0.877, 0.889] },
        { id: 'usdcad', name: '美元/加元 USDCAD', inv: true, px: [1.38, 1.3765, 1.3905] },
        { id: 'usdcnh', name: '美元/离岸人民币 USDCNH', inv: true, lev: 50, px: [7.15, 7.135, 7.195] }
      ])
    },
    {
      id: 'metal', name: '黄金白银', sub: '现货、COMEX 期货、上期所期货',
      note: '现货黄金（XAUUSD）按 1 手 = 100 盎司的保证金合约计算；期货的保证金比例是参考值，请以交易所和期货公司的最新标准为准。',
      items: [].concat(
        mk(FX, [
          { id: 'xauusd', name: '现货黄金 XAUUSD', mult: 100, tick: 0.01, digits: 2, slip: 30, px: [3820, 3805, 3865] },
          { id: 'xagusd', name: '现货白银 XAGUSD', mult: 5000, tick: 0.001, digits: 3, slip: 30, lev: 50, px: [45, 44.7, 45.9] }
        ]),
        mk(CME, [
          { id: 'gc', name: 'COMEX 黄金 GC', mult: 100, tick: 0.1, lev: 16, feeFix: 2.5, px: [3820, 3805, 3865] },
          { id: 'mgc', name: 'COMEX 微型黄金 MGC', mult: 10, tick: 0.1, lev: 16, feeFix: 0.8, px: [3820, 3812, 3844] },
          { id: 'si', name: 'COMEX 白银 SI', mult: 5000, tick: 0.005, lev: 10, feeFix: 2.5, px: [45, 44.7, 45.9] }
        ]),
        mk(CN, [
          { id: 'au', name: '沪金 au', mult: 1000, tick: 0.02, lev: 6.67, px: [880, 879.2, 882.4] },
          { id: 'ag', name: '沪银 ag', mult: 15, tick: 1, lev: 6.25, px: [10300, 10240, 10480] }
        ]))
    },
    {
      id: 'index', name: '股指期货', sub: '美国、中国、香港',
      note: '保证金比例是参考值。美国期货的保证金是按固定金额收取的，这里折算成了大致的比例；很多经纪商的日内保证金远低于此，但隔夜会恢复。',
      items: [].concat(
        mk(CME, [
          { id: 'es', name: '标普500 ES', group: '美国', mult: 50, tick: 0.25, lev: 15, feeFix: 2.5, px: [7300, 7290, 7330] },
          { id: 'mes', name: '微型标普 MES', group: '美国', mult: 5, tick: 0.25, lev: 15, feeFix: 0.8, px: [7300, 7290, 7330] },
          { id: 'nq', name: '纳指100 NQ', group: '美国', mult: 20, tick: 0.25, lev: 15, feeFix: 2.5, px: [26900, 26860, 27020] },
          { id: 'mnq', name: '微型纳指 MNQ', group: '美国', mult: 2, tick: 0.25, lev: 15, feeFix: 0.8, px: [26900, 26860, 27020] },
          { id: 'ym', name: '道指 YM', group: '美国', mult: 5, tick: 1, lev: 15, feeFix: 2.5, px: [48000, 47920, 48240] },
          { id: 'mym', name: '微型道指 MYM', group: '美国', mult: 0.5, tick: 1, lev: 15, feeFix: 0.8, px: [48000, 47920, 48240] },
          { id: 'rty', name: '罗素2000 RTY', group: '美国', mult: 50, tick: 0.1, lev: 12, feeFix: 2.5, px: [2500, 2494, 2518] },
          { id: 'm2k', name: '微型罗素 M2K', group: '美国', mult: 5, tick: 0.1, lev: 12, feeFix: 0.8, px: [2500, 2494, 2518] }
        ]),
        mk(CN, [
          { id: 'if', name: '沪深300 IF', group: '中国', mult: 300, tick: 0.2, lev: 8.33, fee: 0.0023, px: [4200, 4197, 4209] },
          { id: 'ih', name: '上证50 IH', group: '中国', mult: 300, tick: 0.2, lev: 8.33, fee: 0.0023, px: [2800, 2797, 2809] },
          { id: 'ic', name: '中证500 IC', group: '中国', mult: 200, tick: 0.2, lev: 8.33, fee: 0.0023, px: [6000, 5996, 6012] },
          { id: 'im', name: '中证1000 IM', group: '中国', mult: 200, tick: 0.2, lev: 8.33, fee: 0.0023, px: [6200, 6196, 6212] }
        ]),
        mk(CME, [
          { id: 'hsi', name: '恒生指数 HSI', group: '香港 / 新加坡', ccy: 'HKD', mult: 50, tick: 1, lev: 10, feeFix: 12, px: [25000, 24940, 25180] },
          { id: 'mhi', name: '小型恒指 MHI', group: '香港 / 新加坡', ccy: 'HKD', mult: 10, tick: 1, lev: 10, feeFix: 5, px: [25000, 24940, 25180] },
          { id: 'cn50', name: '富时中国A50', group: '香港 / 新加坡', mult: 1, tick: 1, lev: 10, feeFix: 1.5, px: [14000, 13960, 14120] }
        ]))
    },
    {
      id: 'cn', name: '中国期货', sub: '商品、股指、国债',
      note: '保证金比例按「交易所标准 + 期货公司加收」的常见水平取整，节假日前后和行情剧烈时会上调。手续费各品种、各公司差别很大（有的按比例，有的按每手固定金额，平今仓另算），请改成你自己的费率。',
      items: mk(CN, [
        { id: 'rb', name: '螺纹钢 rb', group: '黑色', mult: 10, tick: 1, lev: 10, px: [3200, 3180, 3260] },
        { id: 'hc', name: '热卷 hc', group: '黑色', mult: 10, tick: 1, lev: 10, px: [3350, 3330, 3410] },
        { id: 'i', name: '铁矿石 i', group: '黑色', mult: 100, tick: 0.5, lev: 6.67, px: [780, 774, 798] },
        { id: 'jm', name: '焦煤 jm', group: '黑色', mult: 60, tick: 0.5, lev: 6.67, px: [1200, 1188, 1236] },
        { id: 'cu', name: '沪铜 cu', group: '有色 / 贵金属', mult: 5, tick: 10, lev: 10, px: [80000, 79850, 80450] },
        { id: 'al', name: '沪铝 al', group: '有色 / 贵金属', mult: 5, tick: 5, lev: 10, px: [20500, 20420, 20740] },
        { id: 'zn', name: '沪锌 zn', group: '有色 / 贵金属', mult: 5, tick: 5, lev: 10, px: [23000, 22900, 23300] },
        { id: 'ni', name: '沪镍 ni', group: '有色 / 贵金属', mult: 1, tick: 10, lev: 7.14, px: [125000, 124300, 127100] },
        { id: 'au2', name: '沪金 au', group: '有色 / 贵金属', mult: 1000, tick: 0.02, lev: 6.67, px: [880, 879.2, 882.4] },
        { id: 'ag2', name: '沪银 ag', group: '有色 / 贵金属', mult: 15, tick: 1, lev: 6.25, px: [10300, 10240, 10480] },
        { id: 'lc', name: '碳酸锂 lc', group: '有色 / 贵金属', mult: 1, tick: 50, lev: 8.33, px: [75000, 74200, 77400] },
        { id: 'si2', name: '工业硅 si', group: '有色 / 贵金属', mult: 5, tick: 5, lev: 8.33, px: [9000, 8930, 9210] },
        { id: 'sc', name: '原油 sc', group: '能源化工', mult: 1000, tick: 0.1, lev: 8.33, px: [600, 599.2, 602.4] },
        { id: 'fu', name: '燃料油 fu', group: '能源化工', mult: 10, tick: 1, lev: 8.33, px: [3000, 2975, 3075] },
        { id: 'ta', name: 'PTA', group: '能源化工', mult: 5, tick: 2, lev: 12.5, px: [5000, 4970, 5090] },
        { id: 'ma', name: '甲醇 MA', group: '能源化工', mult: 10, tick: 1, lev: 11.1, px: [2400, 2382, 2454] },
        { id: 'sa', name: '纯碱 SA', group: '能源化工', mult: 20, tick: 1, lev: 8.33, px: [1300, 1288, 1336] },
        { id: 'fg', name: '玻璃 FG', group: '能源化工', mult: 20, tick: 1, lev: 8.33, px: [1200, 1188, 1236] },
        { id: 'ru', name: '橡胶 ru', group: '能源化工', mult: 10, tick: 5, lev: 10, px: [15500, 15420, 15740] },
        { id: 'ec', name: '集运指数（欧线）ec', group: '能源化工', mult: 50, tick: 0.1, lev: 5, px: [1800, 1784, 1848] },
        { id: 'm', name: '豆粕 m', group: '农产品', mult: 10, tick: 1, lev: 11.1, px: [3000, 2982, 3054] },
        { id: 'y', name: '豆油 y', group: '农产品', mult: 10, tick: 2, lev: 11.1, px: [8000, 7950, 8150] },
        { id: 'p', name: '棕榈油 p', group: '农产品', mult: 10, tick: 2, lev: 10, px: [8600, 8540, 8780] },
        { id: 'c', name: '玉米 c', group: '农产品', mult: 10, tick: 1, lev: 11.1, px: [2300, 2288, 2336] },
        { id: 'sr', name: '白糖 SR', group: '农产品', mult: 10, tick: 1, lev: 11.1, px: [5600, 5570, 5690] },
        { id: 'cf', name: '棉花 CF', group: '农产品', mult: 5, tick: 5, lev: 11.1, px: [13500, 13420, 13740] },
        { id: 'lh', name: '生猪 lh', group: '农产品', mult: 16, tick: 5, lev: 10, px: [13000, 12950, 13150] },
        { id: 'if2', name: '沪深300 IF', group: '股指 / 国债', mult: 300, tick: 0.2, lev: 8.33, fee: 0.0023, px: [4200, 4197, 4209] },
        { id: 'ih2', name: '上证50 IH', group: '股指 / 国债', mult: 300, tick: 0.2, lev: 8.33, fee: 0.0023, px: [2800, 2797, 2809] },
        { id: 'ic2', name: '中证500 IC', group: '股指 / 国债', mult: 200, tick: 0.2, lev: 8.33, fee: 0.0023, px: [6000, 5996, 6012] },
        { id: 'im2', name: '中证1000 IM', group: '股指 / 国债', mult: 200, tick: 0.2, lev: 8.33, fee: 0.0023, px: [6200, 6196, 6212] },
        { id: 't', name: '10 年期国债 T', group: '股指 / 国债', mult: 10000, tick: 0.005, lev: 40, fee: 0, feeFix: 3, px: [108, 107.92, 108.24] },
        { id: 'tl', name: '30 年期国债 TL', group: '股指 / 国债', mult: 10000, tick: 0.01, lev: 25, fee: 0, feeFix: 3, px: [115, 114.92, 115.24] },
        { id: 'cn-x', name: '其他品种（自定义）', group: '其他', mult: 10, tick: 1, lev: 10, custom: true, px: [3000, 2970, 3090] }
      ])
    },
    {
      id: 'stock', name: '股票', sub: 'A 股、美股',
      note: '不带杠杆时把杠杆设为 1；融资融券可以按实际倍数填写。A 股最少买 100 股，且普通账户只能做多、当天买入次日才能卖出。',
      items: [
        mk({ ccy: 'CNY', mode: 'lev', lev: 1, maxLev: 3, mult: 1, unit: '股', step: 100, tick: 0.01, fee: 0.05, feeFix: 0, slip: 0, mmr: 0 }, [{ id: 'ashare', name: 'A 股', px: [50, 48.5, 54.5] }])[0],
        mk({ ccy: 'USD', mode: 'lev', lev: 1, maxLev: 4, mult: 1, unit: '股', step: 1, tick: 0.01, fee: 0, feeFix: 0, slip: 0, mmr: 0 }, [{ id: 'us', name: '美股', px: [347, 340, 368] }])[0],
        mk({ ccy: 'HKD', mode: 'lev', lev: 1, maxLev: 3, mult: 1, unit: '股', step: 100, tick: 0.01, fee: 0.13, feeFix: 0, slip: 0, mmr: 0 }, [{ id: 'hk', name: '港股（每手股数各不相同）', custom: true, px: [400, 392, 424] }])[0]
      ]
    }
  ];
  P.CCY = { USDT: 'USDT', USD: '美元', CNY: '元', HKD: '港元' };
  P.DEFAULT_CAPITAL = { USDT: 1000, USD: 10000, CNY: 100000, HKD: 100000 };

  P.market = function (id) { for (var i = 0; i < P.MARKETS.length; i++) if (P.MARKETS[i].id === id) return P.MARKETS[i]; return P.MARKETS[0]; };
  P.inst = function (marketId, id) {
    var m = P.market(marketId);
    for (var i = 0; i < m.items.length; i++) if (m.items[i].id === id) return m.items[i];
    return m.items[0];
  };
  /* 把用户改过的规格盖到默认值上 */
  P.spec = function (inst, ov) {
    var o = {}, k;
    for (k in inst) o[k] = inst[k];
    if (ov) for (k in ov) if (ov[k] != null && isFinite(ov[k])) o[k] = ov[k];
    if (!(o.min > 0)) o.min = o.step;
    return o;
  };

  /* ---------- 数字格式 ---------- */
  P.fmt = function (x, maxDec, minDec) {
    if (x == null || !isFinite(x)) return '—';
    var d = maxDec == null ? 2 : maxDec;
    var s = Math.abs(x).toFixed(d);
    if (d > 0 && minDec !== d) {
      s = s.replace(/0+$/, '');
      var have = s.indexOf('.') < 0 ? 0 : s.length - s.indexOf('.') - 1;
      if (s.charAt(s.length - 1) === '.') { s = s.slice(0, -1); have = 0; }
      if (minDec && have < minDec) s = Math.abs(x).toFixed(minDec);
    }
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (x < 0 && Number(s) !== 0 ? '−' : '') + parts.join('.');
  };
  /* 金额: 大数不留小数, 小数目留两位 */
  P.money = function (x) { return P.fmt(x, Math.abs(x) >= 10000 ? 0 : 2); };
  P.pct = function (x, d) { return isFinite(x) ? P.fmt(x * 100, d == null ? 2 : d) + '%' : '—'; };
  function floorStep(q, step) {
    var n = Math.floor(q / step + 1e-9);
    return Math.round(n * step * 1e8) / 1e8;
  }
  P.floorStep = floorStep;

  /* ---------- 仓位 ----------
   * input: { capital, riskMode: 'pct'|'amt', riskPct, riskAmt, entry, stop, target, lev,
   *          mult, step, min, tick, inv, fee, feeFix, slip, mmr, mode, iso }
   * 方向由止损在入场价的哪一侧决定。 */
  P.calc = function (a) {
    var out = { ok: false, warn: [] };
    var cap = +a.capital, entry = +a.entry, stop = +a.stop, lev = +a.lev;
    if (!(cap > 0)) { out.need = '填入本金'; return out; }
    if (!(entry > 0) || !(stop > 0)) { out.need = '填入入场价和止损价'; return out; }
    if (entry === stop) { out.need = '止损价不能等于入场价'; return out; }
    if (!(lev >= 1)) lev = 1;
    var mult = +a.mult > 0 ? +a.mult : 1, step = +a.step > 0 ? +a.step : 1, min = +a.min > 0 ? +a.min : step;
    var tick = +a.tick > 0 ? +a.tick : 0, fee = Math.max(0, +a.fee || 0) / 100, feeFix = Math.max(0, +a.feeFix || 0), slip = Math.max(0, +a.slip || 0);
    var long = stop < entry, dir = long ? 1 : -1;
    function conv(price) { return a.inv ? 1 / price : 1; }                       // 报价货币 → 账户货币
    function notional1(price) { return price * mult * conv(price); }             // 1 单位数量的名义价值
    function fee1(price) { return notional1(price) * fee + feeFix; }
    var slip1 = slip * tick * mult * conv(entry);                                // 来回合计

    var dist = Math.abs(entry - stop);
    var move1 = dist * mult * conv(stop);                                        // 1 单位打到止损的价差亏损
    var cost1 = fee1(entry) + fee1(stop) + slip1;                                // 1 单位的来回成本
    var loss1 = move1 + cost1;

    var riskAmt = a.riskMode === 'amt' ? +a.riskAmt : cap * (+a.riskPct) / 100;
    if (!(riskAmt > 0)) { out.need = '填入每笔愿意亏损的比例或金额'; return out; }

    var qtyRaw = riskAmt / loss1;
    var qtyRisk = floorStep(qtyRaw, step);
    var margin1 = notional1(entry) / lev;
    var qtyMargin = floorStep(cap / (margin1 + fee1(entry)), step);              // 保证金 (含开仓手续费) 够开多少
    var qty = Math.min(qtyRisk, qtyMargin);
    var capped = qtyRisk > qtyMargin + 1e-12;
    var riskSmall = qtyRisk < min - 1e-12;                                        // 最小一手的亏损就超过了风险限额
    var noMargin = qtyMargin < min - 1e-12;                                       // 保证金连最小一手都不够
    var tooSmall = riskSmall || noMargin;
    if (tooSmall) qty = 0;

    out.ok = true;
    out.side = long ? 'long' : 'short';
    out.dist = dist; out.distPct = dist / entry; out.distTicks = tick ? dist / tick : NaN;
    out.riskAmt = riskAmt; out.riskPct = riskAmt / cap;
    out.qtyRaw = qtyRaw; out.qtyRisk = qtyRisk; out.qtyMargin = qtyMargin; out.qty = qty;
    out.capped = capped; out.tooSmall = tooSmall; out.noMargin = noMargin;
    out.minMargin = min * margin1;
    out.loss1 = loss1; out.cost1 = cost1; out.minLoss = min * loss1;
    out.notional = qty * notional1(entry);
    out.margin = out.notional / lev;
    out.marginPct = out.margin / cap;
    out.effLev = out.notional / cap;
    out.lev = lev;
    out.cost = qty * cost1;
    out.loss = qty * loss1;
    out.lossPct = out.loss / cap;
    out.costShare = loss1 > 0 ? cost1 / loss1 : 0;

    /* 目标 */
    var target = +a.target;
    if (target > 0 && target !== entry) {
      var okSide = long ? target > entry : target < entry;
      if (!okSide) out.warn.push({ k: 'target', lvl: 'bad', text: '目标价应该在入场价的' + (long ? '上方' : '下方') + '（现在按止损位置判断是做' + (long ? '多' : '空') + '）。' });
      else {
        var gain1 = Math.abs(target - entry) * mult * conv(target) - fee1(entry) - fee1(target) - slip1;
        out.target = { rr: Math.abs(target - entry) / dist, rrNet: gain1 / loss1, profit: qty * gain1, profitPct: qty * gain1 / cap, dist: Math.abs(target - entry) };
      }
    }

    /* 强平 / 追保 */
    var mmr = Math.max(0, +a.mmr || 0) / 100;
    if (a.iso && lev > 1) {
      var liq = entry * (1 - dir * (1 / lev - mmr));
      if (liq > 0 && (long ? liq < entry : liq > entry)) {
        out.liq = liq; out.liqPct = Math.abs(liq - entry) / entry;
        out.liqBeforeStop = long ? stop <= liq : stop >= liq;
      }
    }
    if (qty > 0) {
      /* 权益跌到只剩占用保证金 (期货的追保线) 和 本金亏完, 分别在什么价位 */
      var perPoint = qty * mult * conv(entry);
      var callMove = (cap - out.margin) / perPoint, wipeMove = cap / perPoint;
      var call = entry - dir * callMove, wipe = entry - dir * wipeMove;
      if (call > 0) { out.call = call; out.callPct = callMove / entry; }
      if (wipe > 0) { out.wipe = wipe; out.wipePct = wipeMove / entry; }
      out.callBeforeStop = !a.iso && callMove < dist;
    }

    /* 提醒 */
    var W = out.warn;
    if (riskSmall) {
      W.push({ k: 'small', lvl: 'bad', text: '最小下单量 ' + P.fmt(min, 8) + ' 打到止损就要亏 ' + P.money(out.minLoss) + '（本金的 ' + P.pct(out.minLoss / cap) + '），超过了你设定的风险。可以缩小止损距离、换更小的合约，或者这笔不做。' + (noMargin ? '另外，保证金也不够开最小的一手。' : '') });
    } else if (noMargin) {
      W.push({ k: 'nomargin', lvl: 'bad', text: '保证金不够开最小的一手：开 ' + P.fmt(min, 8) + ' 需要保证金约 ' + P.money(out.minMargin) + '，超过了本金 ' + P.money(cap) + '。这个合约对现在的本金来说太大了，换更小的合约，或者按实际情况调整保证金比例。' });
    } else if (capped) {
      W.push({ k: 'margin', lvl: 'warn', text: '按风险算可以开 ' + P.fmt(qtyRisk, 8) + '，但保证金只够开 ' + P.fmt(qtyMargin, 8) + '。已按保证金上限计算，实际风险是本金的 ' + P.pct(out.lossPct) + '。提高杠杆可以开足，但强平价也会更近。' });
    }
    if (out.liqBeforeStop) W.push({ k: 'liq', lvl: 'bad', text: '止损还没到，仓位就先被强平了：' + P.fmt(lev, 2) + ' 倍杠杆的逐仓强平价大约在 ' + P.fmt(out.liq, a.digits == null ? 2 : a.digits) + '。降低杠杆，或者把止损放近一些。' });
    if (out.callBeforeStop) W.push({ k: 'call', lvl: 'bad', text: '还没到止损，账户权益就已经低于占用的保证金，会先被要求追加保证金或强制减仓。这笔仓位相对本金太大了。' });
    if (qty > 0 && out.marginPct > 0.5) W.push({ k: 'usage', lvl: 'warn', text: '这一笔占用了本金的 ' + P.pct(out.marginPct, 0) + ' 作为保证金。行情稍有不利就可能被要求追加保证金，也没有余地再开别的仓位。' });
    if (out.costShare > 0.2) W.push({ k: 'cost', lvl: 'warn', text: '手续费和滑点占了这笔止损亏损的 ' + P.pct(out.costShare, 0) + '。止损太紧时，成本会吃掉大部分优势。' });
    if (out.riskPct > 0.05) W.push({ k: 'risk', lvl: 'warn', text: '每笔风险 ' + P.pct(out.riskPct, 1) + '：连亏 5 笔，账户就少了 ' + P.pct(1 - Math.pow(1 - Math.min(out.riskPct, 0.99), 5), 0) + '。多数职业交易者把它控制在 0.5% ~ 2%。' });
    if (out.target && out.target.rrNet < 1) W.push({ k: 'rr', lvl: 'warn', text: '扣掉成本后的盈亏比只有 ' + P.fmt(out.target.rrNet, 2) + '。要靠它赚钱，胜率得超过 ' + P.pct(1 / (1 + out.target.rrNet), 0) + '。' });
    return out;
  };

  /* ---------- 凯利 ----------
   * p 胜率 (0~1), b 盈亏比 (平均盈利 ÷ 平均亏损)。f 是「每笔亏损时亏掉本金的比例」, 也就是每笔风险。 */
  P.kelly = function (p, b) {
    if (!(p > 0 && p < 1) || !(b > 0)) return { ok: false };
    var f = p - (1 - p) / b;
    return { ok: true, f: f, ev: p * b - (1 - p), be: 1 / (1 + b), p: p, b: b };
  };
  P.growth = function (p, b, f) {
    if (f >= 1) return -Infinity;
    return p * Math.log(1 + b * f) + (1 - p) * Math.log(1 - f);
  };
  /* n 笔交易里, 至少出现一次「连续亏损 k 笔」的概率 (q = 单笔亏损概率) */
  P.runProb = function (q, k, n) {
    if (k <= 0) return 1;
    if (k > n) return 0;
    var s = [], i, t, hit = 0;
    for (i = 0; i < k; i++) s.push(0);
    s[0] = 1;
    for (t = 0; t < n; t++) {
      var nx = [];
      for (i = 0; i < k; i++) nx.push(0);
      for (i = 0; i < k; i++) {
        if (!s[i]) continue;
        nx[0] += s[i] * (1 - q);
        if (i + 1 >= k) hit += s[i] * q; else nx[i + 1] += s[i] * q;
      }
      s = nx;
    }
    return hit;
  };
  /* 蒙特卡洛: 每笔押 f, 胜率 p, 盈亏比 b, 做 n 笔, 跑 paths 次。种子固定, 同样的输入结果不变。 */
  P.simulate = function (o) {
    var n = o.n || 100, paths = o.paths || 2000, rnd = PA.rng(o.seed || 20240229);
    var ends = [], dds = [], deep = 0, half = 0, i, t;
    var f = Math.min(o.f, 0.999);
    for (i = 0; i < paths; i++) {
      var eq = 1, peak = 1, dd = 0;
      for (t = 0; t < n; t++) {
        eq *= rnd() < o.p ? 1 + o.b * f : 1 - f;
        if (eq > peak) peak = eq;
        else if (1 - eq / peak > dd) dd = 1 - eq / peak;
      }
      ends.push(eq); dds.push(dd);
      if (dd >= 0.3) deep++;
      if (dd >= 0.5) half++;
    }
    ends.sort(function (x, y) { return x - y; });
    dds.sort(function (x, y) { return x - y; });
    function q(arr, k) { return arr[Math.min(arr.length - 1, Math.floor(arr.length * k))]; }
    return { n: n, median: q(ends, 0.5), p5: q(ends, 0.05), p95: q(ends, 0.95), ddMedian: q(dds, 0.5), dd95: q(dds, 0.95), dd30: deep / paths, dd50: half / paths };
  };
  /* ---------- 交易日志 ---------- */
  /* 方向由止损和入场的相对位置决定, 和仓位计算一致 */
  P.tradeSide = function (entry, stop) { return stop < entry ? 'long' : 'short'; };
  /* 一笔交易的结果是几 R: 价格盈亏 ÷ 初始止损距离 (不含手续费) */
  P.tradeR = function (entry, stop, exit) {
    var risk = Math.abs(entry - stop);
    if (!(risk > 0) || !isFinite(exit)) return NaN;
    return (stop < entry ? 1 : -1) * (exit - entry) / risk;
  };
  /* 胜率的 95% 误差范围 (正负多少, 0~1): 样本越小越宽 */
  P.winRateMargin = function (n, p) {
    if (!(n > 0)) return NaN;
    if (p == null || !isFinite(p)) p = 0.5;
    p = Math.min(0.9, Math.max(0.1, p));
    return 1.96 * Math.sqrt(p * (1 - p) / n);
  };
})(typeof window !== 'undefined' ? window : globalThis);
