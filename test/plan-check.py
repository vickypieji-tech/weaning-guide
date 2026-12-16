#!/usr/bin/env python3
"""추천 식단 전수 점검 — src/data.js + src/app.js 를 quickjs 위에서 그대로 실행해
   '그날의 새 재료'가 추천 식단에 들어갔는지 240일 전부 확인한다.

   사용: python3 test/plan-check.py [--share] [--days]
"""
import pathlib
import sys

import quickjs

ROOT = pathlib.Path(__file__).resolve().parent.parent
use_share = '--share' in sys.argv

data = (ROOT / ('share/src/data.js' if use_share else 'src/data.js')).read_text(encoding='utf-8')
app = (ROOT / ('share/src/app.js' if use_share else 'src/app.js')).read_text(encoding='utf-8')

# 테스트 중에는 실제 저장 키를 절대 건드리지 않는다
app = app.replace("'weaning-guide-2026-v1'", "'__test_only__'").replace("'weaning-share-2026-v1'", "'__test_only__'")

STUB = r"""
const __stub = (() => {
  const fn = function () { return p; };
  const p = new Proxy(fn, {
    get(t, k) {
      if (k === Symbol.toPrimitive) return () => '';
      if (k === 'toString') return () => '';
      if (k === 'valueOf') return () => 0;
      if (k === 'then') return undefined;
      if (k === Symbol.iterator) return function* () {};
      if (k === 'length') return 0;
      if (k === 'forEach') return () => {};
      if (k === 'value' || k === 'textContent' || k === 'innerHTML') return '';
      if (k === 'checked') return false;
      return p;
    },
    set() { return true; },
    apply() { return p; },
    has() { return true; }
  });
  return p;
})();
const document = {
  title: '',
  body: __stub, documentElement: __stub, head: __stub,
  addEventListener() {}, removeEventListener() {},
  querySelector: () => __stub, querySelectorAll: () => [],
  getElementById: () => __stub,
  createElement: () => __stub,
  createTextNode: () => __stub
};
const __store = {};
const localStorage = {
  getItem: k => (Object.prototype.hasOwnProperty.call(__store, k) ? __store[k] : null),
  setItem: (k, v) => { __store[k] = String(v); },
  removeItem: k => { delete __store[k]; }
};
const window = {
  document, localStorage, scrollY: 0, scrollX: 0, innerWidth: 390, innerHeight: 844,
  addEventListener() {}, removeEventListener() {}, scrollTo() {},
  matchMedia: () => __stub, location: { href: 'https://example.test/', reload() {} },
  setTimeout: (f, t) => 0, clearTimeout: () => {}
};
const navigator = { userAgent: 'quickjs' };
const setTimeout = (f, t) => 0;
const clearTimeout = () => {};
"""

CHECK = r"""
(() => {
  const out = [];
  const w = window.__weaning;
  if (!w) return JSON.stringify({ error: 'window.__weaning 없음' });
  const short = n => String(n).replace(/\s*\(.*?\)\s*/g, '');
  const TOK = { rice: '쌀', oat: '오트밀', wheat: '밀가루', kelp: '다시마 육수' };
  const tok = f => TOK[f.id] || short(f.name);
  const orig = { start: w.state.start, avoid: w.state.avoid };
  const cases = [['2026-11-30', true], ['2026-11-27', true], ['2026-11-27', false], ['2026-12-05', true]];
  for (const [start, avoid] of cases) {
    w.state.start = start; w.state.avoid = avoid;
    const plan = w.plan;
    const miss = [], dup = [];
    let days = 0;
    for (const d of plan) {
      if (!d.food) continue;
      days++;
      const nm = tok(d.food);
      if (d.menu.indexOf(nm) < 0) miss.push('D+' + d.i + ' ' + nm + ' => ' + d.menu);
      // 한 끼 안에서 같은 재료가 두 번 나오는지 (끼니별로 나눠서 확인)
      for (const seg of d.menu.split('/')) {
        let cnt = 0, q = 0;
        while ((q = seg.indexOf(nm, q)) >= 0) { cnt++; q += nm.length; }
        if (cnt > 1) dup.push('D+' + d.i + ' ' + nm + ' x' + cnt + ' [' + seg.trim() + ']');
      }
    }
    out.push({ start: start, avoid: avoid, total: plan.length, days: days,
               missing: miss.length, dup: dup.length,
               miss10: miss.slice(0, 12), dup5: dup.slice(0, 6) });
  }
  w.state.start = orig.start; w.state.avoid = orig.avoid;
  return JSON.stringify(out);
})()
"""

SAMPLES = r"""
(() => {
  const w = window.__weaning;
  const short = n => String(n).replace(/\s*\(.*?\)\s*/g, '');
  const lines = [];
  for (const start of ['2026-11-30', '2026-11-27']) {
    w.state.start = start; w.state.avoid = true;
    const plan = w.plan;
    lines.push('== 시작일 ' + start + ' (주말·공휴일 회피) ==');
    for (const d of plan) {
      if (!d.food) continue;
      lines.push('D+' + d.i + ' ' + d.dkey + ' ' + d.st.short + ' | 새 재료 ' + short(d.food.name) + ' | ' + d.menu);
    }
  }
  return lines.join('\n');
})()
"""

ctx = quickjs.Context()
ctx.eval(STUB)
ctx.eval(data)
ctx.eval(app)
print('build:', 'share' if use_share else 'root')
print(ctx.eval(CHECK))
if '--days' in sys.argv:
    print(ctx.eval(SAMPLES))
