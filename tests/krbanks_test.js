// node tests/krbanks_test.js — 한국 은행 송금 비용 계산(web/krbanks.js) 검사
const assert = require('assert');
const K = require('../web/krbanks.js');
const J = require('../web/data/kr-banks.json');

// 수수료 구간: 달러 환산 금액으로 고름
const tiers = [[500, 2500], [10000, 10000], [null, 12500]];
assert.strictEqual(K.feeFor(tiers, 400), 2500);
assert.strictEqual(K.feeFor(tiers, 500), 2500);
assert.strictEqual(K.feeFor(tiers, 5000), 10000);
assert.strictEqual(K.feeFor(tiers, 20000), 12500);
assert.strictEqual(K.feeFor(3500, 1e9), 3500);

// 비용 내역의 합 = 총비용, 받는 NZD 와 맞물림
const o = { r: 800, usdkrw: 1300, spread: 1.5, pref: 50, recv: { fee: 12 }, mid: 20 };
const item = { fee: [[5000, 3000], [null, 5000]], cable: 5000 };
const q = K.quote(item, 10000000, o);
assert.strictEqual(q.fee, 5000);                 // 1,000만원 ≈ US$7,692 > 5,000
const send = 10000000 - 10000, m = 0.0075;
assert.ok(Math.abs(q.nzd - (send / (800 * (1 + m)) - 32)) < 1e-9);
const sum = q.parts.margin + q.parts.kr + q.parts.nz;
assert.ok(Math.abs(sum - q.cost) < 1e-6, `${sum} vs ${q.cost}`);
assert.ok(Math.abs(q.cost - (10000000 - q.nzd * 800)) < 1e-6);

// 우대율이 오르면 받는 돈이 늘고, 마진 0 가정이면 마진 비용 0
assert.ok(K.quote(item, 1e7, { ...o, pref: 90 }).nzd > q.nzd);
assert.strictEqual(K.quote(item, 1e7, { ...o, zeroSpread: true }).parts.margin, 0);

// ANZ: NZ$300 미만은 수취 수수료 없음
const small = K.quote({ fee: 0, cable: 0 }, 100000, { ...o, recv: { fee: 15, free_under: 300 }, mid: 0 });
assert.ok(Math.abs(small.parts.nz) < 1e-9);

// 데이터 파일: 모든 항목 계산 가능, 출처 번호 유효
for (const it of J.remit.items) {
  const v = K.quote(it, 5e6, { ...o, recv: J.remit.recv[0] });
  assert.ok(Number.isFinite(v.nzd) && v.nzd > 0, it.id);
  assert.ok(J.sources[it.src], `src ${it.id}`);
  if (it.src2 != null) assert.ok(J.sources[it.src2], `src2 ${it.id}`);
}
assert.ok(J.remit.items.filter((x) => x.nzd !== false).length >= 3, '비교할 은행이 너무 적음');
for (const k of ['spread_src', 'pref_src', 'excluded_src']) if (J.remit[k] != null) assert.ok(J.sources[J.remit[k]], k);
assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(J.checked), 'checked 날짜 형식');
for (const c of J.changes || []) assert.ok(c.date && Array.isArray(c.items) && c.items.length, 'changes 형식');
for (const x of [...J.exchange.items, ...J.deposit.items, ...J.remit.recv]) {
  assert.ok(['ok', 'mid', 'chk'].includes(x.status), JSON.stringify(x));
  assert.ok(J.sources[x.src], `src ${x.name || x.bank}`);
}
console.log('krbanks ok');
