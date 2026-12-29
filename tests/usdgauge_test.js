// 달러 게이지 화면 계산: 파이썬이 적은 점수와 같은지, '만약에'가 맞는 쪽으로 움직이는지
const assert = require('assert'), fs = require('fs'), path = require('path');
const U = require('../web/usdgauge.js'), D = JSON.parse(fs.readFileSync(path.join(__dirname, '../web/data/usd.json'), 'utf8'));
for (const c of Object.keys(D.pairs)) {
  const p = D.pairs[c], now = U.parts(D, c, 'now');
  assert(Math.abs(U.score(now) - p.score) <= 1, `${c} 점수`);
  // 식이 두 곳에 있으니 파이썬과 같은 값이 나오는지 확인
  assert(Math.abs(now.rate - D.weights.rate * Math.max(-1, Math.min(1, (p.raw.gap - p.raw.gap_avg) / 2))) < 0.3, `${c} 금리 식`);
  if (!c.endsWith('USD')) for (const q of ['fin', 'war', 'cut']) assert.deepStrictEqual(U.parts(D, c, q), now, '달러가 없는 짝은 만약에로 안 움직임');
  else { assert(U.parts(D, c, 'fin').stress === D.weights.stress && U.parts(D, c, 'war').war === D.weights.war); assert(U.parts(D, c, 'cut').rate <= now.rate); }
  assert(p.wk.r.length === p.wk.s.length && p.wk.r.length > 1500);
  if (p.flip.hi && p.flip.lo) assert(p.flip.hi < p.flip.lo);
}
assert.deepStrictEqual([30, 25, 0, -25, -40].map((s) => U.verdict(D, 'NZD_USD', s).z), [1, 1, 0, -1, -1]);
assert(U.verdict(D, 'NZD_USD', -30).head === 'NZ달러' && U.verdict(D, 'KRW_USD', 40).head === '달러' && U.verdict(D, 'NZD_AUD', 40).head === '호주달러' && U.verdict(D, 'KRW_NZD', -40).head === '원화');
// 종합: 파이썬과 같은 점수·1등, 비중 합 100, 점수 합 0
for (const q of ['now', 'fin', 'war', 'cut']) {
  const o = U.overall(D, q);
  assert(Object.values(o.sh).reduce((a, b) => a + b, 0) === 100 && Math.abs(Object.values(o.sco).reduce((a, b) => a + b, 0)) < 1e-9);
  assert(o.sh[o.ord[0]] >= o.sh[o.ord[1]] && o.sh[o.ord[1]] >= o.sh[o.ord[2]] && o.sh[o.ord[2]] >= o.sh[o.ord[3]]);
  for (const c in o.vs) assert(o.vs[c].win.length + o.vs[c].tie.length + o.vs[c].lose.length === 3);
}
const o = U.overall(D, 'now'); for (const c in o.sco) assert(Math.abs(o.sco[c] - D.all.score[c]) <= 1);
assert.strictEqual(o.top, D.all.top);
assert.strictEqual(Object.keys(D.pairs).length, 6);
console.log('usdgauge ok');
