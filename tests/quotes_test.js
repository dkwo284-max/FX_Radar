// node tests/quotes_test.js — 금액 구간별 업체 견적(web/quotes.js)
const assert = require('assert'), Q = require('../web/quotes.js'), D = require('../web/data/fx.json').quotes;
const t = (amount, a, b) => ({ amount, mid: 700, providers: [{ name: 'A', received: amount * 700 * (1 - a / 100), fee: 10, rate: 690 }, { name: 'B', received: amount * 700 * (1 - b / 100), fee: 0, rate: 680 }] });
const q = { tiers: [t(10000, 2, 1), t(1000, 1, 5)] }, near = (a, b) => assert(Math.abs(a - b) < 1e-6, `${a} ${b}`);
near(Q.at(q, 1000).find((x) => x.name === 'B').cost, 5);
near(Q.at(q, 10000)[0].cost, 1); assert.strictEqual(Q.at(q, 10000)[0].name, 'B', '큰 금액에서는 순위가 바뀐다');
near(Q.at(q, Math.sqrt(1e7)).find((x) => x.name === 'B').cost, 3);              // 로그로 한가운데
near(Q.at(q, 1e6)[0].cost, 1);                                                  // 맨 위 구간보다 크면 그대로
near(Q.at(q, 100).find((x) => x.name === 'A').cost, (1 - (90 * 690) / 70000) * 100);   // 작은 금액은 고정 수수료를 뺀다
assert.deepStrictEqual(Q.at(null, 100), []); assert.deepStrictEqual(Q.table(q).amounts, [1000, 10000]);
if (D && D.tiers) { const r = Q.table(D); assert(r.rows.length && r.rows.every((x) => x.c.every((v) => v == null || (v > -2 && v < 30))), '총비용 범위'); }
console.log('quotes ok');
