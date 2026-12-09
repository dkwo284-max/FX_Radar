// node tests/limit_test.js — 한도 계산(web/limit.js) 검사
const assert = require('assert');
const L = require('../web/limit.js');
const R = { annual_usd: 100000, after_limit_per_tx_usd: 5000, emig_usd: 100000, fa_report_krw: 5e8 };
// 2026-01-01 ~ 2026-12-31 매일: NZD 1 = 800원, NZD 1 = 0.6 USD → 1달러 = 1333.33원
const s = { d: [], KRW: [], USD: [] };
for (let t = Date.UTC(2025, 0, 1); t <= Date.UTC(2026, 11, 31); t += 864e5) { s.d.push(new Date(t).toISOString().slice(0, 10)); s.KRW.push(800); s.USD.push(0.6); }
s.KRW[s.d.indexOf('2026-03-02')] = null;   // 빈 값은 건너뛰고 직전 고시일
const k = 800 / 0.6;

assert.ok(Math.abs(L.krwPerUsd(s, '2026-03-02') - k) < 1e-9);
assert.deepStrictEqual(L.usdOf({ dir: 'kr2nz', d: '2026-02-01', a: 1e6, usd: 700 }, s), { usd: 700, est: false });
const e = L.usdOf({ dir: 'kr2nz', d: '2026-02-01', a: k * 1000 }, s);
assert.ok(e.est && Math.abs(e.usd - 1000) < 1e-6);
assert.strictEqual(L.usdOf({ dir: 'nz2kr', d: '2026-02-01', a: 5000 }, s).usd, 0);

const log = [
  { d: '2025-12-20', dir: 'kr2nz', a: k * 30000, r: 800 },            // 작년: 달력 기준에선 빠지고 최근 12개월엔 들어감
  { d: '2026-02-10', dir: 'kr2nz', a: k * 20000, r: 800 },
  { d: '2026-05-10', dir: 'kr2nz', a: 0, r: 800, usd: 10000 },
  { d: '2026-06-01', dir: 'kr2nz', a: k * 50000, r: 800, doc: 'doc' },   // 증빙: 제외
  { d: '2026-07-01', dir: 'kr2nz', a: k * 40000, r: 800, doc: 'emig' },  // 이주비: 제외, 이주비 누계
  { d: '2026-08-01', dir: 'nz2kr', a: 9000, r: 800 },
];
const c = L.calc(log, s, R, '2026-12-09', 'calendar');
assert.ok(Math.abs(c.used - 30000) < 1e-6, c.used);
assert.ok(Math.abs(c.rem - 70000) < 1e-6 && Math.abs(c.pct - 30) < 1e-9);
assert.ok(Math.abs(c.usedDoc - 90000) < 1e-6 && Math.abs(c.emigTotal - 40000) < 1e-6);
assert.strictEqual(c.n, 2); assert.strictEqual(c.est, 1);
assert.deepStrictEqual(c.reset, { d: '2027-01-01', days: 23, usd: c.used });
assert.strictEqual(c.months.length, 12); assert.strictEqual(c.months[1].m, '2026-02');
assert.ok(Math.abs(c.months[1].used - 20000) < 1e-6 && Math.abs(c.months[5].doc - 50000) < 1e-6);
assert.ok(Math.abs(c.remKRW - 70000 * k) < 1e-3 && Math.abs(c.remNZD - 70000 / 0.6) < 1e-6);
assert.ok(c.reach && !c.reach.inPeriod);   // 30k/343일 페이스면 올해 안 도달 안 함

const r = L.calc(log, s, R, '2026-12-09', 'rolling');
assert.ok(Math.abs(r.used - 60000) < 1e-6);
assert.deepStrictEqual([r.reset.d, Math.round(r.reset.usd)], ['2026-12-20', 30000]);
assert.strictEqual(r.months[0].m, '2026-01'); assert.strictEqual(r.months[11].m, '2026-12');

const full = L.calc([{ d: '2026-03-01', dir: 'kr2nz', a: 0, r: 800, usd: 100000 }], s, R, '2026-04-01', 'calendar');
assert.strictEqual(full.rem, 0); assert.ok(full.reach.done);
const fast = L.calc([{ d: '2026-01-31', dir: 'kr2nz', a: 0, r: 800, usd: 31000 }], s, R, '2026-01-31', 'calendar');
assert.ok(fast.reach.inPeriod && fast.reach.d.startsWith('2026-04'), fast.reach.d);   // 하루 1000달러 → 69일 뒤

// 계획: 남은 70,000달러 = 93,333,333원, 매달 3천만 원 → 3.1개월
const p = L.planReach(30e6, c, '2026-12-09');
assert.ok(Math.abs(p.months - 70000 * k / 30e6) < 1e-9 && p.at === '2027-03' && !p.inPeriod);
const tight = { ...c, rem: 10000, remKRW: 10000 * k };
const sc = L.capSchedule([{ d: '2026-12-25', a: 1e7 }, { d: '2026-12-28', a: 1e7 }, { d: '2027-01-25', a: 1e7 }], tight, '2026-12-09');
assert.deepStrictEqual(sc.map((x) => [x.a, x.cut]), [[1e7, 0], [3330000, 6670000], [1e7, 0]]);
const scR = L.capSchedule([{ d: '2027-01-25', a: 2e7 }], { ...tight, mode: 'rolling' }, '2026-12-09');
assert.deepStrictEqual(scR.map((x) => x.a), [13330000]);

// 해외금융계좌: 월말 잔액 NZ$700,000 × 800원 = 5.6억 → 넘음, 2027년 6월 신고
const fa = L.faCheck([{ m: '2026-03', a: 700000 }, { m: '2026-04', a: 500000 }, { m: 'bad', a: 1 }], s, 5e8);
assert.strictEqual(fa.rows.length, 2); assert.strictEqual(fa.rows[1].end, '2026-03-31');
assert.ok(fa.rows[1].over && !fa.rows[0].over);
assert.deepStrictEqual(fa.due, [{ year: 2026, file: '2027-06' }]);
console.log('limit_test: ok');
