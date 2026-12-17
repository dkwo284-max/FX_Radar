// node tests/routes_test.js — 송금 경로 시나리오·IBKR 이자 계산(web/routes.js)과 data/routes.json 검사
const assert = require('assert');
const F = require('../web/routes.js');
const R = require('../web/data/routes.json');
const K = require('../web/data/kr-banks.json');
const N = require('../web/data/nz-banks.json');
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));

// 전신환: 외화×환율 + 마진 + 고정 수수료 = 원화
const t = F.tt(1e7, 1000, 1, 50, 10000);
assert.ok(near(t.fx * 1000 * 1.005, 1e7 - 10000) && near(t.fx * 1000 + t.margin + t.fixed, 1e7));
assert.strictEqual(F.tt(5000, 1000, 1, 0, 10000).fx, 0, '수수료보다 적으면 0');

// IBKR 환전: 최소 US$2, 0.2bp, 호가 0.02%
const fx = { bp: 0.2, min: 2, slip: 0.02 };
assert.ok(near(F.ibFx(1000, fx), 2.2) && near(F.ibFx(2e6, fx), 40 + 400) && F.ibFx(0, fx) === 0);

// IBKR 이자: IBKR 계산기 예시(총자산 8만, 현금 2만, 3.83% → 실효 1.532%)
assert.ok(near((F.ibInt(20000, 3.83, 10000, 80000, 100000) / 20000) * 100, 1.532));
assert.strictEqual(F.ibInt(9000, 3.38, 10000, 9000, 100000), 0, '첫 US$1만은 0%');
assert.ok(near(F.ibInt(200000, 3.38, 10000, 200000, 100000), 190000 * 0.0338), '총자산 10만 이상이면 감액 없음');

// 통로: 원화/rn − 한국 마진 − 수수료 = 받은 금액(NZ$ 환산)
const mk = { rn: 720, ru: 1354.6 }, u = mk.rn / mk.ru;
const rv = K.remit.recv.find((x) => x.bank === 'ANZ');
const P = (pu = R.kr.pref.usd, pn = R.kr.pref.nzd, toss = R.kr.toss.fee) => ({
  nzd: { spread: K.remit.spread_pct, pref: pn, fixed: R.kr.fixed, mid: K.remit.mid_fee_nzd, recv: rv.fee, free: rv.free_under || 0 },
  usd: { spread: R.kr.usd_spread, pref: pu, fixed: R.kr.fixed, mid: R.kr.mid_usd, recv: R.nz.recv },
  conv: R.nz.conv, fx: R.ibkr.fx, toss: { pct: R.kr.toss.pct, fee: toss, pref: R.kr.toss.pref, mid: R.kr.toss.mid },
});
for (const krw of [3e5, 1e6, 1e7, 1e8, 1e9, 1e10]) {
  const C = F.conduits(krw, mk, P()), ideal = krw / mk.rn;
  for (const k of ['nzd', 'usd', 'ib', 'toss']) {
    const c = C[k], got = c.cur === 'NZD' ? c.amt : c.amt / u;
    assert.ok(c.kr >= 0 && c.fee >= 0 && got >= 0, `${k} ${krw} 비용은 0 이상`);
    assert.ok(near(ideal - c.kr - c.fee, got, 1e-9), `${k} ${krw} 비용 합이 맞음`);
  }
  const rc = F.remitCosts(krw, mk, P());
  for (const k of ['nzd', 'usd', 'ib', 'toss']) assert.ok(near(rc[k].cost, ideal - rc[k].nzd) && rc[k].pct >= 0, k);
  if (krw >= 1e7) assert.ok(rc.usd.pct > rc.ib.pct + R.nz.conv * 0.9, 'NZ 은행 환전은 IBKR 환전보다 대략 conv% 비쌈');
}
// 우대율이 같으면 NZD 직송과 USD → IBKR 경로는 비슷하고, USD 우대가 크면 IBKR 경로가 싸짐
const r1 = F.remitCosts(1e8, mk, P(50, 50)), r9 = F.remitCosts(1e8, mk, P(90, 50));
assert.ok(Math.abs(r1.nzd.pct - r1.ib.pct) < 0.1 && r9.ib.pct < r1.ib.pct && r9.ib.pct < r9.nzd.pct);

// 시나리오: final = ideal − kr − fee − conv + 세후 이자 + 환율 변화, 순위는 final 순
const I = R.ibkr;
for (const H of [0, 3, 6, 12, 24]) for (const d of [0, -5, 7]) for (const krw of [1e7, 1e8, 1e9]) {
  const o = { H, tax: 33, d, nav: 0, N, I }, res = F.scenarios(krw, mk, P(), o);
  assert.strictEqual(res.S.length, H ? 7 : 4, `H=${H} 시나리오 수`);
  for (const s of res.S) {
    assert.ok(near(s.final, res.ideal - s.kr - s.fee - s.conv + s.int + s.fx, 1e-9), `${s.id} H${H} d${d} 합`);
    assert.ok(near(s.net, s.final - res.ideal, 1e-9));
    if (!H) assert.ok(s.int === 0 && s.fx === 0, '바로 쓰면 이자·환율 변화 없음');
    if (s.cur === 'NZD') assert.strictEqual(s.fx, 0, 'NZD 보관은 환율 영향 없음');
    if (s.cur === 'USD' && H && d) assert.ok(Math.sign(s.fx) === Math.sign(d), `${s.id} 환율 부호`);
  }
}
// 세율이 오르면 이자가 줄고, 다른 자산(nav)이 있으면 IBKR 이자가 늘어남
const sA = F.scenarios(1e8, mk, P(), { H: 12, tax: 10.5, d: 0, nav: 0, N, I }).S, sB = F.scenarios(1e8, mk, P(), { H: 12, tax: 39, d: 0, nav: 0, N, I }).S;
for (const s of sA) { const b = sB.find((x) => x.id === s.id); assert.ok(b.int <= s.int + 1e-9, s.id); }
const ibA = sA.find((s) => s.id === 'usd_ibkr'), ibN = F.scenarios(1e8, mk, P(), { H: 12, tax: 10.5, d: 0, nav: 100000, N, I }).S.find((s) => s.id === 'usd_ibkr');
const ua = F.conduits(1e8, mk, P()).ib.amt;
assert.ok(ibN.int > ibA.int && near(ibN.w.rate, (I.usd.rate * (ua - I.usd.first)) / ua), '총자산 US$10만 이상이면 첫 US$1만만 빠짐');

// 은행 이자 vs IBKR: 높은 순 정렬, IBKR 실효 = 공식대로
for (const krw of [1e7, 1e8, 5e8]) {
  const X = F.rateOptions(krw, mk, { N, I, nav: 0, tax: 33 });
  assert.deepStrictEqual(X.map((x) => x.id).sort(), ['ib_nzd', 'ib_usd', 'nzd_call', 'nzd_td', 'usd_call', 'usd_td']);
  for (let i = 1; i < X.length; i++) assert.ok(X[i - 1].rate >= X[i].rate);
  const usd = krw / mk.ru, ib = X.find((x) => x.id === 'ib_usd');
  assert.ok(near(ib.rate, (Math.max(0, usd - I.usd.first) / usd) * I.usd.rate * Math.min(1, usd / I.full)) && ib.rate <= I.usd.rate);
  for (const x of X) assert.ok(near(x.year, (((x.cur === 'NZD' ? krw / mk.rn : usd / u) * x.rate) / 100) * 0.67), x.id);
}
// IBKR이 기준 이율을 넘는 잔액(이분법)
const cx = F.ibCross(1.89, I, 0);
assert.ok(cx > I.usd.first && near((F.ibInt(cx, I.usd.rate, I.usd.first, cx, I.full) / cx) * 100, 1.89, 1e-6));
assert.strictEqual(F.ibCross(I.usd.rate + 1, I, 0), null, '공시보다 높은 기준은 못 넘음');

// 데이터 파일
assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(R.checked) && /^\d{4}-\d{2}-\d{2}$/.test(I.usd.asof) && /^\d{4}-\d{2}-\d{2}$/.test(R.kr.toss.free_until));
for (const s of R.sources) assert.ok(s.t && /^https:\/\//.test(s.u), s.t);
const srcs = [I.usd, I.nzd, I.fx, I.wd, I.dep, R.kr.toss].flatMap((x) => x.src).concat(R.kr.pref_src, R.nz.conv_src, [R.kr.usd_spread_src, I.usd.fed]);
for (const i of srcs) assert.ok(Number.isInteger(i) && R.sources[i], `src ${i}`);
for (const x of [I.usd, I.nzd, I.fx, I.wd, I.dep, R.kr.toss]) assert.ok(['ok', 'srch', 'mid', 'est'].includes(x.st), JSON.stringify(x).slice(0, 60));
assert.ok(I.usd.rate > 0 && I.usd.rate < 10 && I.nzd.rate >= 0 && I.nzd.rate < 10 && I.usd.first > 0 && I.nzd.first > 0 && I.full === 100000);
assert.ok(R.kr.usd_spread > 0 && R.kr.usd_spread < 3 && R.nz.conv > 0 && R.nz.conv < 5 && R.kr.pref.usd >= 0 && R.kr.pref.usd <= 100);
assert.ok(R.notes.length >= 5 && R.notes.every((n) => typeof n === 'string' && n.length > 20));
assert.ok(!R.notes.some((n) => /−\d+% ~ \+\d+%/.test(n)), '환율 범위는 화면이 계산(고정 숫자 금지)');
// 파킹끼리 금액 구간(parkCmp): 정기예금 빼고 언제든 꺼내는 돈끼리
const pkp = { N, I, nav: 0, tax: 33, conv: R.nz.conv, fx: I.fx };
const pk0 = F.parkCmp(mk, pkp), row = (pk, id) => pk.rows.find((r) => r.id === id);
assert.deepStrictEqual(pk0.rows.map((r) => r.id), ['usd', 'usd_fx', 'nzd', 'park', 'ib_nzd']);
const park = F.bestPark(N.sv);
assert.ok(park && N.sv.filter((r) => r.bank && ['수시입출금', '보너스', '노티스'].includes(r.type)).every((r) => r.rate <= park.rate), '파킹 최고 = 은행 수시·보너스·노티스 중 최고');
assert.ok(!N.sv.some((r) => !r.bank && r.rate > park.rate && r.provider === park.who), '비은행은 파킹 최고에서 뺌');
assert.ok(F.bestCall(N.sv).rate <= park.rate);
// 달러 이자만: 경계 = 그 금액의 NZ 은행 외화통장 최고 금리를 IBKR 실효가 넘는 곳(ibCross 와 같은 값)
const uRow = row(pk0, 'usd'), uB = F.bestUsdBank(N.usd.rows, uRow.segs[0][0] / mk.ru, 0, 'call');
const uX = F.ibCross(uB.rate, I, 0);
assert.ok(uRow.segs.length === 1 && uRow.segs[0][1] === pk0.hi && near(uRow.segs[0][0] / mk.ru, uX, 1e-3), `usd 경계 ${uRow.segs[0][0] / mk.ru} vs ibCross ${uX}`);
for (const k of [0.98, 1.02]) { const a = uRow.at(uRow.segs[0][0] * k); assert.strictEqual(a.ib > a.bank, k > 1, `경계 ${k} 양쪽`); }
// IBKR NZD(공시 0.1%대·첫 NZ$1.5만 무이자)는 어떤 금액에서도 NZD 수시입출금보다 낮음
assert.ok(row(pk0, 'ib_nzd').never);
// 경계 순서: 외화통장(낮은 금리) < NZD 수시 < NZD 파킹 최고. 1년 환전 비용까지 치면 더 일찍(또는 늘)
const from = (pk, id) => { const r = row(pk, id); return r.never ? Infinity : r.segs[0][0]; };
assert.ok(from(pk0, 'usd') < from(pk0, 'nzd') && from(pk0, 'nzd') < from(pk0, 'park'));
assert.ok(from(pk0, 'usd_fx') <= from(pk0, 'usd'));
// IBKR 에 함께 둘 자산(NAV)이 있으면 깎이는 비율이 줄어 경계가 내려감
const pkN = F.parkCmp(mk, { ...pkp, nav: 100000 });
assert.ok(from(pkN, 'usd') < from(pk0, 'usd') && from(pkN, 'nzd') < from(pk0, 'nzd'));
// 은행 금리가 IBKR 공시보다 높으면 '늘 은행'
const hiSv = N.sv.map((r) => (r.id === F.bestCall(N.sv).row.id ? { ...r, rate: I.usd.rate + 1 } : r));
assert.ok(row(F.parkCmp(mk, { ...pkp, N: { ...N, sv: hiSv } }), 'nzd').never);
console.log('routes ok');
