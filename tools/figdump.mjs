#!/usr/bin/env node
/* 写课程示意图时的小帮手: 打印某个单元每张图的K线数值和均线, 方便核对「有没有碰到均线」之类的细节
 *   node tools/figdump.mjs ema          */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = f => vm.runInThisContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f });
['js/util.js', 'js/ta.js', 'js/fig.js', 'js/course/00-core.js'].forEach(load);
fs.readdirSync(path.join(ROOT, 'js/course')).filter(f => /^[1-9]\d-/.test(f)).sort().forEach(f => load('js/course/' + f));
const u = PA.course.unit(process.argv[2]);
if (!u) { console.log('没有这个单元。可用: ' + PA.course.all().map(x => x.id).join(' ')); process.exit(1); }
for (const c of u.cards) for (const f of (c.figs || (c.fig ? [c.fig] : []))) {
  const b = PA.fig.build(f), names = Object.fromEntries(Object.entries(b.names).map(([k, v]) => [v, k]));
  console.log('\n# ' + c.h);
  b.bars.forEach((x, i) => console.log(String(i).padStart(3), (names[i] || '').padEnd(5), 'o', x.o.toFixed(2), 'h', x.h.toFixed(2), 'l', x.l.toFixed(2), 'c', x.c.toFixed(2), f.ema ? ' ema ' + b.ema[i].toFixed(2) + (x.l <= b.ema[i] && x.h >= b.ema[i] ? '  ←碰到' : x.h < b.ema[i] ? '  ↓整根在下' : '') : ''));
}
