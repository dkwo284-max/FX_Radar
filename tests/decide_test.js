// 결론 하나(decide.js): 엇갈림 처리 · 방향별 문장 · 목표에 닿을 확률이 파이썬 표와 같은지
const assert = require('assert');
const F = require('../web/decide.js');

// 1년 위치 → 두 방향은 항상 서로 반대
for (const p of [0, 9.9, 10, 29, 30, 69, 70, 89, 90, 100]) assert.strictEqual(F.level(p, 'nz') + F.level(p, 'kr'), 0, `level ${p}`);
assert.strictEqual(F.levelName(F.level(4.7, 'nz')), '아주 유리');
assert.strictEqual(F.levelName(F.level(4.7, 'kr')), '아주 불리');

// 규칙은 내림, 과거 확률은 오름 → 엇갈림(방향을 정하지 않는다)
const m = F.direction(-0.12, 70.5);
assert.deepStrictEqual([m.kind, m.dir], ['mixed', 0]);
assert.deepStrictEqual([F.direction(0.2, 65).kind, F.direction(0.2, 65).dir], ['both', 1]);
assert.deepStrictEqual([F.direction(0.05, 66).kind, F.direction(0.05, 66).dir], ['one', 1]);
assert.strictEqual(F.direction(0.05, 55).kind, 'flat');
assert.strictEqual(F.direction(null, null).kind, 'flat');

// 결론: 같은 재료면 두 방향의 말이 서로 모순되지 않는다
const nz = F.decide({ dir: 'nz', pct: 4.7, score: -0.12, pUp: 70.5 }), kr = F.decide({ dir: 'kr', pct: 4.7, score: -0.12, pUp: 70.5 });
assert.strictEqual(nz.act, 'now'); assert.ok(nz.why.includes('엇갈려'));
assert.strictEqual(kr.act, 'urgent');
assert.strictEqual(F.decide({ dir: 'nz', pct: 5, score: -0.3, pUp: 30 }).act, 'half');     // 유리한데 더 내려갈 근거 → 일부만
assert.strictEqual(F.decide({ dir: 'nz', pct: 5, score: 0.3, pUp: 70 }).act, 'now');
assert.strictEqual(F.decide({ dir: 'kr', pct: 50, score: 0.3, pUp: 70 }).act, 'later');
assert.strictEqual(F.decide({ dir: 'nz', pct: 50, score: 0.3, pUp: 70 }).act, 'early');
assert.strictEqual(F.decide({ dir: 'kr', pct: 5, score: 0.3, pUp: 70 }).act, 'wait');
assert.strictEqual(F.decide({ dir: 'nz', pct: 50, score: 0, pUp: 50 }).act, 'even');

// 목표에 닿을 확률: 파이썬(downside.py)이 만든 표(2026-12-24)와 0.6%p 안에서 같아야 한다
const last = 719.41, vol = 8.8, L = [2, 4, 6, 8];
const rows = [
  { days: 21, center: 722.3, touch: [37.2, 8.2, 1.0, 0.1], up: [48.8, 15.3, 3.0, 0.4] },
  { days: 63, center: 736.6, touch: [48.2, 19.8, 6.7, 1.8], up: [79.6, 56.0, 34.4, 18.4] },
  { days: 126, center: 738.91, touch: [63.3, 37.0, 19.7, 9.4], up: [84.3, 66.8, 49.7, 34.6] }];
for (const r of rows) L.forEach((x, i) => {
  const d = F.touch(last, last * (1 - x / 100), r.center, vol, r.days), u = F.touch(last, last * (1 + x / 100), r.center, vol, r.days);
  assert.ok(Math.abs(d - r.touch[i]) < 0.6, `down ${r.days} ${x}: ${d} vs ${r.touch[i]}`);
  assert.ok(Math.abs(u - r.up[i]) < 0.6, `up ${r.days} ${x}: ${u} vs ${r.up[i]}`);
});
assert.strictEqual(F.touch(700, 700, 710, 8.8, 21), 100);
assert.strictEqual(F.touch(700, 0, 710, 8.8, 21), null);

// 회의: 은행마다 가까운 것 하나씩, 결과를 기다리는 회의는 따로
const cb = { banks: { nz: { meetings: [{ date: '2027-02-10' }, { date: '2027-03-17' }] }, kr: { meetings: [{ date: '2027-01-14' }, { date: '2027-02-25' }], pending: { date: '2026-11-26' } }, us: { meetings: [{ date: '2026-12-09' }, { date: '2027-01-27' }] } } };
const x = F.meetings(cb, '2026-12-25', 3);
assert.deepStrictEqual(x.next.map((q) => q.b + q.date), ['kr2027-01-14', 'us2027-01-27', 'nz2027-02-10']);
assert.deepStrictEqual(x.wait.map((q) => q.b), ['kr']);
assert.deepStrictEqual(F.meetings(null, '2026-12-25').next, []);
console.log('decide_test: 통과');
