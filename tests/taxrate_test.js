// node tests/taxrate_test.js — 내 정보로 이자 세율 계산(web/taxrate.js)과 송금 경로·IBKR 세후 비교(web/routes.js)
const assert = require('assert');
const T = require('../web/taxrate.js');
const F = require('../web/routes.js');
const R = require('../web/data/routes.json');
const N = require('../web/data/nz-banks.json');
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));

// RWT 구간(2024-07-31부터, IRD): 경계 금액은 아래 구간
for (const [inc, r] of [[0, 10.5], [15600, 10.5], [15601, 17.5], [53500, 17.5], [53501, 30], [78100, 30], [78101, 33], [180000, 33], [180001, 39]]) {
  assert.strictEqual(T.rwt(inc), r, `RWT ${inc}`);
}
assert.deepStrictEqual(T.bracket(60000), { lo: 53500, hi: 78100, rate: 30 });
assert.strictEqual(T.bracket(2e5).hi, Infinity);

// 기간 → 1년 (시급은 주당 시간 × 52주)
assert.strictEqual(T.annual(5000, 'm'), 60000);
assert.strictEqual(T.annual(1000, 'w'), 52000);
assert.strictEqual(T.annual(30, 'h', 40), 62400);
assert.strictEqual(T.annual('70000', 'y'), 70000);
assert.strictEqual(T.annual(30, 'h', 0), 0);

// PIR(2025-04-01부터): 과세소득과 과세소득+PIE 소득 두 조건
assert.strictEqual(T.pir(15600, 37900), 10.5);   // 합계 53,500
assert.strictEqual(T.pir(15600, 37901), 17.5);
assert.strictEqual(T.pir(15601, 0), 17.5);
assert.strictEqual(T.pir(53500, 24600), 17.5);   // 합계 78,100
assert.strictEqual(T.pir(53500, 24601), 28);
assert.strictEqual(T.pir(53501, 0), 28);

// 이자도 소득에 들어감: 50,000 + 100,000×4% = 54,000 → 30%. PIE 는 과세소득 50,000(≤53,500)·합계 54,000(≤78,100) → 17.5%
let c = T.calc({ res: 'nz', inc: 50000, per: 'y', dep: 100000, ird: true }, 4);
assert.ok(c.has && c.total === 54000 && c.bank === 30 && c.ibkr === 30 && c.pie === 17.5, JSON.stringify(c));
assert.deepStrictEqual(c.br, { lo: 53500, hi: 78100, rate: 30 });
// 시급 30 × 주 40시간 = 62,400 + 이자 2,100 → 30%
c = T.calc({ res: 'nz', inc: 30, per: 'h', hrs: 40, dep: 50000, ird: true }, 4.2);
assert.ok(c.earned === 62400 && near(c.total, 64500) && c.bank === 30 && c.pie === 28);
// 버는 돈을 안 넣으면 은행 기본값 33%, PIE 28%
c = T.calc({ res: 'nz', inc: '', per: 'y', dep: 50000, ird: true });
assert.ok(!c.has && c.bank === 33 && c.pie === 28 && c.ibkr === 33 && c.br === null);
// 0을 넣으면(이자 2,000만 소득) 10.5%
c = T.calc({ res: 'nz', inc: 0, per: 'y', dep: 50000, ird: true }, 4);
assert.ok(c.has && c.bank === 10.5 && c.pie === 10.5 && c.ibkr === 10.5);
// IRD 번호를 안 내면 은행 45%(비신고 세율), PIE 28%, IBKR(미리 안 뗌)은 한계세율
c = T.calc({ res: 'nz', inc: 52000, per: 'y', dep: 50000, ird: false }, 4);
assert.ok(c.kind === 'noird' && c.bank === 45 && c.pie === 28 && c.ibkr === 30, JSON.stringify(c));
// 과도기 거주자: 해외 이자(IBKR) 면세, NZ 은행·PIE 는 그대로
c = T.calc({ res: 'nz', inc: 70000, per: 'y', dep: 50000, ird: true, tr: true }, 4.2);
assert.ok(c.tr && c.bank === 30 && c.ibkr === 0 && c.pie === 28);
// 한국 거주자: 대략값 15.4%, PIE 는 비거주자 28%
c = T.calc({ res: 'kr', inc: 1e6, per: 'y', dep: 5e4 });
assert.ok(c.kind === 'kr' && c.bank === 15.4 && c.ibkr === 15.4 && c.pie === 28);
// 직접 고른 세율 하나 → 상품별
assert.deepStrictEqual(T.manual(33), { bank: 33, pie: 28, ibkr: 33 });
assert.deepStrictEqual(T.manual(17.5), { bank: 17.5, pie: 17.5, ibkr: 17.5 });
assert.deepStrictEqual(T.manual(45), { bank: 45, pie: 28, ibkr: 33 });
assert.deepStrictEqual(T.manual(15.4), { bank: 15.4, pie: 28, ibkr: 15.4 });

// routes.keeps: 세후 남는 비율. 예전 호출(세율 하나)은 IBKR = 은행, PIE = min(세율, 28)
const K = F.keeps({ tax: 30, taxIb: 0, taxPie: 17.5 });
assert.ok(near(K.b, 0.7) && K.i === 1 && near(K.p, 0.825) && K.of({ pie: true }) === K.p && K.of({}) === K.b && K.of(null) === K.b);
const K2 = F.keeps({ tax: 39 });
assert.ok(K2.i === K2.b && near(K2.p, 0.72));

// rateOptions: 세후 높은 순, IBKR 이자가 면세면 IBKR 세후 = 세전, 은행 상품 세후는 그대로
const mk = { rn: 720, ru: 1354.6 }, I = R.ibkr, by = (X, id) => X.find((x) => x.id === id);
const X0 = F.rateOptions(3e8, mk, { N, I, nav: 0, tax: 33 }), X1 = F.rateOptions(3e8, mk, { N, I, nav: 0, tax: 33, taxIb: 0 });
for (const X of [X0, X1]) for (let i = 1; i < X.length; i++) assert.ok(X[i - 1].after >= X[i].after - 1e-12, '세후 높은 순');
assert.ok(near(by(X0, 'ib_usd').after, by(X0, 'ib_usd').rate * 0.67) && near(by(X0, 'ib_usd').tax, 33));
assert.ok(near(by(X1, 'ib_usd').after, by(X1, 'ib_usd').rate) && by(X1, 'ib_usd').tax === 0);
assert.ok(near(by(X1, 'nzd_td').after, by(X0, 'nzd_td').after) && near(by(X1, 'usd_call').after, by(X0, 'usd_call').after));
// PIE 상품은 PIE 세율(PIR)로
const pieRow = N.sv.find((r) => r.pie && r.bank && r.rate != null);
if (pieRow) assert.strictEqual(F.keeps({ tax: 39, taxPie: 28 }).of(pieRow), 0.72);

// parkCmp: IBKR 이자가 면세면 은행보다 나아지는 금액이 내려감(또는 모든 금액)
const pkp = { N, I, nav: 0, tax: 33, conv: R.nz.conv, fx: I.fx }, from = (pk, id) => { const r = pk.rows.find((x) => x.id === id); return r.never ? Infinity : r.segs[0][0]; };
const p0 = F.parkCmp(mk, pkp), p1 = F.parkCmp(mk, { ...pkp, taxIb: 0 });
assert.ok(p0.taxIb === 33 && p1.taxIb === 0 && p1.tax === 33);
for (const id of ['usd', 'usd_fx', 'nzd', 'park']) assert.ok(from(p1, id) <= from(p0, id), `면세면 ${id} 경계가 내려감`);
assert.ok(from(p1, 'nzd') < from(p0, 'nzd'));
// 세율이 같으면 세후로 비교해도 경계는 세전 비교와 같음(같은 비율을 곱하므로)
const pA = F.parkCmp(mk, { ...pkp, tax: 10.5 }), pB = F.parkCmp(mk, { ...pkp, tax: 39 });
for (const id of ['usd', 'nzd', 'park']) assert.ok(near(from(pA, id), from(pB, id), 1e-6), `같은 세율 ${id}`);

// scenarios: IBKR 이자 세율만 내리면 IBKR 경로만 더 남고 은행 경로는 그대로
const P = {
  nzd: { spread: 1, pref: 90, fixed: 10000, mid: 0, recv: 0, free: 0 }, usd: { spread: 1, pref: 90, fixed: 10000, mid: 0, recv: 0 },
  conv: R.nz.conv, fx: I.fx, toss: { pct: 0.1, fee: 0, pref: 100, mid: 0 },
};
const s0 = F.scenarios(1e8, mk, P, { H: 12, tax: 33, d: 0, nav: 0, N, I }).S, s1 = F.scenarios(1e8, mk, P, { H: 12, tax: 33, taxIb: 0, d: 0, nav: 0, N, I }).S;
const sid = (S, id) => S.find((s) => s.id === id);
assert.ok(sid(s1, 'usd_ibkr').final > sid(s0, 'usd_ibkr').final && near(sid(s1, 'nzd_td').final, sid(s0, 'nzd_td').final) && near(sid(s1, 'usd_bank').final, sid(s0, 'usd_bank').final));
// 월 수수료 있는 외화통장(BNZ 꼴): 세금은 이자에만 붙고 수수료는 그대로 빠짐 → 세후 = 이자 × (1 − 세율) − 수수료
const feeRows = [{ bank: 'X', st: 'ok', call: 2, min: 10000, fee: 6.5, waive: 65000 }, { bank: 'Y', st: 'ok', call: 1.9, min: null, fee: 0 }];
const fX = F.bestUsdBank([feeRows[0]], 50000, 0, 'call', 0.7);
assert.ok(near(fX.rate, (1000 - 78) / 500) && near(fX.after, (700 - 78) / 500) && fX.feeY === 78, JSON.stringify(fX));
let fb = F.bestUsdBank(feeRows, 50000, 0, 'call', 0.7);   // X 1.244% < Y 1.33%
assert.ok(fb.who === 'Y' && near(fb.after, 1.33));
fb = F.bestUsdBank(feeRows, 70000, 0, 'call', 0.7);       // 평균 잔액이 환급 기준을 넘으면 수수료 없음 → X 1.4%
assert.ok(fb.who === 'X' && near(fb.after, 1.4) && fb.feeY === 0);
assert.strictEqual(F.bestUsdBank(feeRows, 5000, 0, 'call', 0.7).who, 'Y', '최소 잔액 미만이면 이자 없이 수수료만');
fb = F.bestUsdBank(feeRows, 50000, 0, 'call');            // 세율을 안 주면 예전처럼 세전
assert.ok(near(fb.after, fb.rate));
const fO = F.rateOptions(50000 * mk.ru, mk, { N: { ...N, usd: { rows: [feeRows[0]] } }, I, nav: 0, tax: 30 }).find((x) => x.id === 'usd_call');
assert.ok(near(fO.after, (700 - 78) / 500) && near(fO.year, (50000 / (mk.rn / mk.ru)) * fO.after / 100), JSON.stringify(fO));
console.log('taxrate ok');
