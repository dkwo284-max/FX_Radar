// node tests/nzbanks_test.js — 은행 탭 계산(web/nzbanks.js)과 data/nz-banks.json 검사
const assert = require('assert');
const B = require('../web/nzbanks.js');
const J = require('../web/data/nz-banks.json');

const loc = [['A', 'B'], ['A', 'A'], ['A', 'A'], ['C', 'B'], ['기타', 'A']];
assert.deepStrictEqual(B.access(loc), [{ bank: 'A', branches: 1, atms: 2, total: 3 }, { bank: 'C', branches: 1, atms: 0, total: 1 }]);

const td = [{ bank: 'A', m6: 3.5, y1: 4, y5: 4.5, min: 5000 }, { bank: 'C', m6: 3.6, y1: 4.2, y5: 4.5, min: 1000 }];
const sv = [{ provider: 'A', product: 'Call', type: '수시입출금', rate: 2, bank: true }, { provider: 'C', product: 'Notice', type: '노티스', rate: 3, bank: true, pie: true },
  { provider: 'Z', product: 'Fund', type: '비은행', rate: 3.5, bank: false }];
const acc = B.access(loc), sc = B.score(td, sv, acc);
assert.strictEqual(sc[0].bank, 'A'); assert.strictEqual(sc[0].savings, 2); assert.strictEqual(sc[1].notice, 3);
assert.ok(!sc.some((r) => r.bank === 'Z'), '비은행은 은행 비교에서 빠짐');
const be = B.best(td, sv, acc);
assert.strictEqual(be.td60.who, 'A, C'); assert.strictEqual(be.call.who, 'A'); assert.strictEqual(be.access.value, 3);

// 세후: 33% 세율, PIE 는 28% 상한, 최소 금액 미만 정기예금 제외
const r = B.afterTax(td, sv, 2000, 33);
assert.ok(!r.some((d) => d.name === 'A 1년 정기예금'));
const pie = r.find((d) => d.name === 'C Notice');
assert.ok(Math.abs(pie.net - 2000 * 0.03 * 0.72) < 1e-9);
assert.ok(r[0].net >= r[r.length - 1].net);

// 데이터 파일
assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(J.checked));
assert.ok(J.td.length >= 5 && J.sv.length >= 5 && J.loc.length >= 100);
for (const x of [...J.td, ...J.sv]) for (const i of x.src) assert.ok(J.sources[i], `src ${x.bank || x.id}`);
for (const x of J.td) for (const [k] of B.TERMS) assert.ok(x[k] == null || (x[k] > 0 && x[k] < 15), `${x.bank} ${k}`);
for (const x of J.sv) assert.ok(x.rate > 0 && x.rate < 15 && (x.base == null || x.base <= x.rate), x.id);
for (const l of J.loc) assert.ok(['A', 'B'].includes(l[1]) && l[2] < -36 && l[2] > -38 && l[3] > 174 && l[3] < 176, JSON.stringify(l));
// 공식 확인 표시
assert.ok(B.isOff({ off: { terms: ['y1'] } }, 'y1') && !B.isOff({ off: { terms: ['y1'] } }, 'y2') && B.isOff({ off: {} }) && !B.isOff({}));
const be2 = B.best([{ bank: 'A', y1: 4, off: { terms: ['y1'] } }, { bank: 'C', y1: 4 }], [], []);
assert.strictEqual(be2.td12.off, false, '공동 1위 중 하나라도 비공식이면 공식 표시 안 함');
for (const x of J.td.filter((r) => r.off)) {
  assert.ok(J.sources[x.off.src] && /^\d{4}-\d{2}-\d{2}$/.test(x.off.asof), x.bank);
  for (const k of x.off.terms) assert.ok(x[k] != null, `${x.bank} ${k} 공식인데 값 없음`);
}
for (const x of J.sv.filter((r) => r.off)) assert.ok(J.sources[x.off.src] && x.src.includes(x.off.src), x.id);
const STS = ['ok', 'na', 'blocked'];
for (const o of J.official || []) { assert.ok(STS.includes(o.st), o.bank); if (o.st === 'ok') assert.ok(J.td.some((r) => r.bank === o.bank && r.off), `${o.bank} ok 인데 off 없음`); }
// 추천 우선순위
{
  const acc2 = [{ bank: 'Big', branches: 30, atms: 60, total: 90 }, { bank: 'Small', branches: 1, atms: 0, total: 1 }];
  const sv2 = [{ id: 'a', provider: 'Big', product: 'Call', type: '수시입출금', rate: 1.0, bank: true }, { id: 'b', provider: 'Small', product: 'Call', type: '수시입출금', rate: 2.5, bank: true },
    { id: 'c', provider: 'Small', product: 'Notice', type: '노티스', rate: 3.2, bank: true }, { id: 'z', provider: 'Fund', product: 'X', type: '비은행', rate: 9, bank: false }];
  const td2 = [{ bank: 'Big', y1: 4.0, min: 5000 }, { bank: 'Small', y1: 4.1, min: 1000 }];
  const near = B.recommend(td2, sv2, acc2, { w: 0.7 }), far = B.recommend(td2, sv2, acc2, { w: 0.15 });
  assert.strictEqual(near.daily[0].bank, 'Big', '가까운 은행 우선이면 생활비 통장은 지점 많은 은행');
  assert.strictEqual(far.daily[0].bank, 'Small', '금리 우선이면 금리 높은 은행');
  assert.strictEqual(far.park.length, 2, '파킹은 은행마다 하나, 비은행 제외');
  assert.ok(!far.park.some((d) => d.bank === 'Fund'));
  assert.strictEqual(far.park.find((d) => d.bank === 'Small').product, 'Notice');
  assert.strictEqual(far.td[0].bank, 'Small');
  assert.ok(near.daily[0].wa > near.park[0].wa && near.park[0].wa > near.td[0].wa, '접근성 비중: 생활비 > 파킹 > 정기예금');
  for (const k of ['daily', 'park', 'td']) for (const d of near[k]) assert.ok(d.score >= 0 && d.score <= 100 && Math.abs(d.pr + d.pa - d.score) <= 0.51, k);
  assert.deepStrictEqual(near.access.map((d) => d.bank), ['Big', 'Small']);
  const real = B.recommend(J.td, J.sv, B.access(J.loc), {});
  assert.ok(real.daily.length >= 3 && real.park.length >= 5 && real.td.length >= 5 && real.access.length >= 5);
}
// 출금 조건
{
  const sv3 = [{ id: 'r', provider: 'Big', product: 'Rapid', type: '수시입출금', rate: 2.2, bank: true, wd: { k: 'fee', free: 1, t: '무료 월 1회' } },
    { id: 'c', provider: 'Small', product: 'Call', type: '수시입출금', rate: 1.9, bank: true, wd: { k: 'free', t: '무제한' } }];
  const acc3 = [{ bank: 'Big', branches: 30, atms: 60, total: 90 }, { bank: 'Small', branches: 1, atms: 0, total: 1 }];
  const rk = B.recommend([], sv3, acc3, { w: 0.4 });
  assert.deepStrictEqual(rk.daily.map((d) => d.bank), ['Small'], '무료 출금 횟수 제한 통장은 생활비 순위에서 빠짐');
  assert.strictEqual(rk.dailyOut[0].bank, 'Big');
  assert.ok(rk.park.some((d) => d.bank === 'Big' && d.wd.k === 'fee'), '파킹 순위에는 남음');
  for (const x of J.sv.filter((r) => r.wd)) { assert.ok(['fee', 'bonus', 'notice', 'free', 'chk'].includes(x.wd.k) && x.wd.t && J.sources[x.wd.src] && x.src.includes(x.wd.src), x.id); if (x.wd.k === 'fee') assert.ok(x.wd.free >= 0, x.id); }
  assert.strictEqual(J.sv.find((r) => r.id === 'bnz-rapid').wd.k, 'fee');
}
// USD 외화예금: 계산 · 환율 효과 · 데이터 · 공식 페이지 읽기
{
  const rows = [{ bank: 'B', st: 'ok', call: 2, min: 10000, fee: 6.5, waive: 65000 }, { bank: 'A', st: 'ok', call: 1.5, td: { d30: 2, d60: 2.2, d90: 2.5, d180: 2.8, d365: 3 }, tdMin: 10000 },
    { bank: 'K', st: 'ok', call: 0 }, { bank: 'W', st: 'na', call: null }];
  const y = B.usdYear(rows, 20000, 33), b = y.find((d) => d.bank === 'B');
  assert.ok(Math.abs(b.net - (20000 * 0.02 * 0.67 - 78)) < 1e-9, '세후 이자 − 월 수수료 12번');
  assert.strictEqual(y[0].bank, 'A'); assert.strictEqual(y[0].kind, 'td');
  assert.ok(!y.some((d) => d.bank === 'W'), '금리를 모르는 은행은 계산에서 빠짐');
  const big = B.usdYear(rows, 70000, 33).find((d) => d.bank === 'B');
  assert.ok(big.fee === 0 && big.waived, '평균 잔액이 환급 기준을 넘으면 수수료 0');
  const small = B.usdYear(rows, 5000, 33), sb = small.find((d) => d.bank === 'B'), std = small.find((d) => d.kind === 'td');
  assert.ok(sb.below && sb.gross === 0 && sb.net === -78, '최소 잔액 미만: 이자 0, 수수료만');
  assert.ok(!std.can && std.net === 0 && !small[small.length - 1].can, '정기예금 최소 미만은 가입 못 함(맨 뒤)');
  // 환율 효과: 1 NZD 당 USD 가 0.6 → 0.5 로 내려가면 USD 보유는 NZD 기준 +20%
  const fh = B.fxHold(['2025-01-01', '2025-06-01', '2026-01-01', '2026-01-02'], [0.6, 0.55, 0.5, 0.48]);
  assert.strictEqual(fh.n, 2); assert.ok(Math.abs(fh.first.r - 20) < 1e-9);
  assert.strictEqual(fh.last.from, '2025-01-01'); assert.ok(Math.abs(fh.last.r - 25) < 1e-9);
  assert.strictEqual(B.fxHold(['2026-01-01'], [0.5]), null);
  // 데이터 파일
  const U = J.usd;
  assert.ok(U && /^\d{4}-\d{2}-\d{2}$/.test(U.checked) && U.rows.length >= 4);
  for (const r of U.rows) {
    assert.ok(['ok', 'srch', 'na'].includes(r.st), r.bank);
    assert.ok(r.call == null || (r.call >= 0 && r.call < 15), `${r.bank} call`);
    assert.ok(r.src.length && r.src.every((i) => J.sources[i]), `${r.bank} src`);
    if (r.st === 'ok') assert.ok(r.off && J.sources[r.off.src] && r.src.includes(r.off.src) && /^\d{4}-\d{2}-\d{2}$/.test(r.off.asof) && r.call != null, `${r.bank} 공식인데 기록 없음`);
    if (r.st === 'na') assert.strictEqual(r.call, null, `${r.bank} 확인 못 했는데 금리 있음`);
    if (r.td) for (const [k] of B.UTERMS) assert.ok(r.td[k] == null || (r.td[k] > 0 && r.td[k] < 15), `${r.bank} ${k}`);
    if (r.fee) assert.ok(r.fee > 0 && r.fee < 100 && (r.waive == null || r.waive > 0), `${r.bank} fee`);
  }
  for (const i of U.nsrc || []) assert.ok(J.sources[i]);
  // 공식 페이지 읽기(scripts/official_rates.js) — 은행 페이지 글자 모양이 바뀌면 여기서 먼저 깨짐
  const S = require('../scripts/official_rates.js');
  const anz = S.flat('Foreign currency accounts\t\n\nAUD\n\n\t\n\nUSD\n\n\nOn call\n\n\t\n\n2.60% p.a.  \n\n\t\n\n1.89% p.a.  \nForeign currency term deposits\t\nAUD\n\t\nUSD\nMinimum deposit\nAUD 10,000\nUSD 10,000\n30 days\n3.36% p.a. \n2.65% p.a. \n60 days\n3.67% p.a. \n3.02% p.a. \n90 days\n4.07% p.a. \n3.47% p.a. \n180 days\n4.03% p.a. \n3.65% p.a. \n365 days\n3.91% p.a. \n3.81% p.a. \nThis material');
  assert.deepStrictEqual(S.usdAnz(anz), { call: 1.89, tdMin: 10000, td: { d30: 2.65, d60: 3.02, d90: 3.47, d180: 3.65, d365: 3.81 } }, 'ANZ: USD 열 위치로 읽음');
  const bnz = S.flat('Currency\tMinimum Tier\tTier 1\tTier 2\nUSD\t10,000\t10,000 to 19,999\n1.94%\t20,000 to 49,999\n1.94%\t500,000 plus\n1.94%\nGBP\t5,000\t5,000 to 9,999\n1.82%\nCountry\tCurrency\tMonthly maintenance fee\nUnited States\tUSD\t6.50\t65,000\nAustralia\tAUD\t13.00\t125,000');
  assert.deepStrictEqual(S.usdBnz(bnz), { tiers: [[10000, 1.94], [20000, 1.94], [500000, 1.94]], min: 10000, call: 1.94, fee: 6.5, waive: 65000 });
  const kw = [{ product_code: 'FCA', property1: 'USD', name: 'FCA  United States Dollars $0 - $9,999 (active)', rate: '0.000000', balance_from: '0.000000' },
    { product_code: 'FCA', property1: 'USD', name: 'FCA  United States Dollars $10,000 + (active)', rate: '0.500000', balance_from: '10000.000000' },
    { product_code: 'FCA', property1: 'AUD', name: 'FCA  Australian Dollars $10,000 + (active)', rate: '0.700000', balance_from: '10000.000000' }];
  assert.deepStrictEqual(S.usdKiwi(kw), { call: 0.5, tiers: [[0, 0], [10000, 0.5]], min: 10000 });
  assert.deepStrictEqual(S.usdKiwi([]), {});
}
console.log('nzbanks ok');
