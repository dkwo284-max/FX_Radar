// 사건 뒤 네 통화의 힘·움직임 크기·다음 발표 고르기
const assert = require('assert'), L = require('../web/live.js');
const s = { d: ['2026-12-01', '2026-12-02', '2026-12-04'], KRW: [800, 800, 880], USD: [0.6, 0.6, 0.6], AUD: [0.9, 0.9, 0.9] };
const r = L.strength(s, '2026-12-03');                       // 고시가 없는 날이면 그 앞 고시일부터
assert.deepStrictEqual(r.d, ['2026-12-02', '2026-12-04']);
assert(r.v.KRW[0] === 0 && r.v.KRW[1] < -6.8 && r.v.KRW[1] > -7, '원화만 10% 약해지면 네 통화 평균보다 약 7% 약함');
assert(Math.abs(r.v.NZD[1] - r.v.USD[1]) < 1e-9 && r.v.USD[1] > 2);
assert(Math.abs(L.CS.reduce((t, c) => t + Math.log(1 + r.v[c][1] / 100), 0)) < 1e-9, '넷의 합은 0');
assert.deepStrictEqual([0.3, 0.8, 1.3, null].map((c) => L.size({ c, sd: 0.6 })[1]), ['', 'm', 'x', '']);
const E = { events: [{ id: 'a', c: 'us', items: [{ at: '2027-01-02T00:00:00Z' }, { at: '2026-01-01T00:00:00Z' }] }, { id: 'b', c: 'kr', items: [{ at: '2027-01-01T00:00:00Z' }] }] }, now = Date.parse('2026-12-31T00:00:00Z');
assert.deepStrictEqual(L.upcoming(E, now, 'all').map((x) => x.e.id), ['b', 'a']); assert.strictEqual(L.upcoming(E, now, 'kr').length, 1); assert.deepStrictEqual(L.upcoming(null, now, 'all'), []);
console.log('live ok');
