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
console.log('nzbanks ok');
