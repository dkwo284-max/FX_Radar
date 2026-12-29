// 달러 게이지 화면 계산: 파이썬이 적은 점수와 같은지, '만약에'가 맞는 쪽으로 움직이는지
const assert = require('assert'), fs = require('fs'), path = require('path');
const U = require('../web/usdgauge.js'), D = JSON.parse(fs.readFileSync(path.join(__dirname, '../web/data/usd.json'), 'utf8'));
for (const c of ['KRW', 'NZD']) {
  const p = D.pairs[c], now = U.parts(D, c, 'now');
  assert(Math.abs(U.score(now) - p.score) <= 1, `${c} 점수`);
  // 식이 두 곳에 있으니 파이썬과 같은 값이 나오는지 확인
  assert(Math.abs(now.rate - D.weights.rate * Math.max(-1, Math.min(1, (p.raw.gap - p.raw.gap_avg) / 2))) < 0.3, `${c} 금리 식`);
  assert(U.parts(D, c, 'fin').stress === D.weights.stress && U.parts(D, c, 'war').war === D.weights.war);
  assert(U.parts(D, c, 'cut').rate <= now.rate);
  assert(p.wk.r.length === p.wk.s.length && p.wk.r.length > 1500);
  if (p.flip.usd && p.flip.loc) assert(p.flip.usd < p.flip.loc);
}
assert.deepStrictEqual([30, 25, 0, -25, -40].map((s) => U.verdict(D, 'NZD', s).z), [1, 1, 0, -1, -1]);
assert(U.verdict(D, 'NZD', -30).head.includes('NZ달러') && U.verdict(D, 'KRW', 40).head.includes('달러'));
console.log('usdgauge ok');
