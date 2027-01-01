// 시나리오 화면 계산: 가정의 곱이 파이썬과 같은지, 가정 자료가 빠짐없는지
const assert = require('assert'), fs = require('fs'), path = require('path');
const S = require('../web/scenario.js'), rd = (p) => JSON.parse(fs.readFileSync(path.join(__dirname, '../web', p), 'utf8'));
const A = rd('notes/scenarios.json'), H = rd('data/scenario.json');
assert.deepStrictEqual(A.list.map((s) => s.k), ['up', 's1', 's2', 's3']);
assert.deepStrictEqual(H.list.map((s) => s.k), A.list.map((s) => s.k));
for (const s of A.list) {
  const c = S.calc(s, H.asof.v), h = H.list.find((x) => x.k === s.k);
  assert(s.nu[0] <= s.nu[1] && s.uk[0] <= s.uk[1] && s.n && s.s && s.why, s.k);
  assert(Math.abs(c.lo - h.lo) <= 1 && Math.abs(c.hi - h.hi) <= 1, `${s.k} 범위`);
  assert((c.side === 0) === h.in, `${s.k} 안팎`);
  if (h.touch != null) assert(h.touch >= 0 && h.touch <= 100);
}
// 더 먼 가정일수록 과거에 닿은 적이 적다(같은 쪽끼리)
const dn = H.list.filter((x) => x.k !== 'up' && x.touch != null); for (let i = 1; i < dn.length; i += 1) assert(dn[i].touch <= dn[i - 1].touch);
// 지금이 어디냐에 따른 쪽
const t = { nu: [0.5, 0.52], uk: [1200, 1300] };
assert.deepStrictEqual([700, 640, 590].map((v) => S.calc(t, v).side), [-1, 0, 1]);
assert(Math.abs(S.calc(t, 700).pl - (600 / 700 - 1) * 100) < 1e-9);
assert.deepStrictEqual([60, 25, 10, 1].map(S.often), ['자주 있던 크기', '가끔 있던 크기', '드문 크기', '거의 없던 크기']);
assert(!S.stale('2027-01-02', '2027-04-01') && S.stale('2027-01-02', '2027-04-10'));
// 은행 전망은 출처 주소·날짜·읽은 방법이 모두 있어야 하고, '은행 전망대로'의 범위는 그 값들 안에서만
for (const b of [...A.banks.nu, ...A.banks.uk, ...A.banks.nz]) assert(/^https:\/\//.test(b.u) && /^\d{4}-\d{2}/.test(b.d) && (b.read === 0 || b.read === 1) && b.v > 0, b.n);
for (const k of ['nu', 'uk']) { const v = A.banks[k].map((b) => b.v), u = A.list[0][k]; assert(Math.min(...v) === u[0] && Math.max(...v) === u[1], `은행 전망 ${k}`); }
console.log('scenario ok');
