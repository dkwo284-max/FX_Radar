// 🧭 송금 경로 시나리오 · 📈 은행 이자 vs IBKR 예치금 이자 (은행 탭). AI 없음.
// 숫자: data/routes.json(IBKR·USD 송금 가정), data/kr-banks.json(NZD 송금 비용), data/nz-banks.json(NZ 은행 금리).
// 환율: fx.json(ECB) — pairs.KRW.last = NZD 1의 원화, pairs.USD.last = NZD 1의 달러. 결과는 모두 NZ$(시장 환율 환산).
(function (root) {
  'use strict';

  // ── 계산(테스트 가능) ──
  /** 한국 은행 전신환 송금: 원화 krw(수수료 포함)로 외화 사기. rate = 외화 1의 원화(매매기준율), spread %, pref 우대율 0~100, fixed 원 */
  function tt(krw, rate, spread, pref, fixed) {
    const m = (spread / 100) * (1 - pref / 100), send = Math.max(0, krw - fixed);
    return { fx: send / (rate * (1 + m)), margin: send - send / (1 + m), fixed: krw - send };
  }
  /** IBKR 환전 비용(US$) = max(최소, 거래액×bp) + 거래액×slip% */
  const ibFx = (usd, f) => (usd > 0 ? Math.max(f.min, (usd * f.bp) / 1e4) + (usd * f.slip) / 100 : 0);
  /** IBKR 현금 연이자(그 통화): 첫 first 무이자, 계좌 총자산 navUsd 가 full 미만이면 navUsd/full 만큼 감액 */
  function ibInt(bal, rate, first, navUsd, full) {
    if (!(bal > first) || !(rate > 0)) return 0;
    return (((bal - first) * rate) / 100) * Math.min(1, Math.max(0, navUsd) / full);
  }

  /**
   * 한국 → 뉴질랜드 송금 통로. mk = { rn: NZD 1의 원화, ru: USD 1의 원화 } (u = rn/ru = NZD 1의 달러)
   * P = { nzd:{spread,pref,fixed,mid,recv,free}, usd:{spread,pref,fixed,mid,recv}, conv(%), fx:{bp,min,slip}, toss:{pct,fee,pref,mid} }
   * 각 통로: 도착 통화·금액(amt), 비용(NZ$ 환산: kr = 한국 환전 마진, fee = 수수료). 항상 krw/rn − kr − fee = amt(NZ$ 환산)
   */
  function conduits(krw, mk, P) {
    const u = mk.rn / mk.ru;
    const a = tt(krw, mk.rn, P.nzd.spread, P.nzd.pref, P.nzd.fixed);
    const nzFee = Math.min(a.fx, P.nzd.mid + (P.nzd.free && a.fx < P.nzd.free ? 0 : P.nzd.recv));
    const nzd = { id: 'nzd', cur: 'NZD', at: 'bank', amt: a.fx - nzFee, kr: a.margin / mk.rn, fee: a.fixed / mk.rn + nzFee };
    const b = tt(krw, mk.ru, P.usd.spread, P.usd.pref, P.usd.fixed);
    const uNet = Math.max(0, b.fx - P.usd.mid), rU = Math.min(uNet, P.usd.recv * u);
    const usd = { id: 'usd', cur: 'USD', at: 'bank', amt: uNet - rU, kr: b.margin / mk.rn, fee: b.fixed / mk.rn + (b.fx - uNet + rU) / u };
    const ib = { id: 'ib', cur: 'USD', at: 'ibkr', amt: uNet, kr: b.margin / mk.rn, fee: b.fixed / mk.rn + (b.fx - uNet) / u };
    // 토스뱅크: 외화통장(환전 0원 + 송금 거래수수료 pct%) vs 원화통장(우대 pref%) 중 많이 받는 쪽
    const T = P.toss, tk = Math.max(0, krw - T.fee), viaFx = (tk / mk.ru) * (1 - T.pct / 100), c = tt(krw, mk.ru, P.usd.spread, T.pref, T.fee);
    const how = viaFx >= c.fx ? 'fx' : 'krw', g = Math.max(viaFx, c.fx), tNet = Math.max(0, g - T.mid);
    const toss = { id: 'toss', cur: 'USD', at: 'ibkr', how, amt: tNet, kr: how === 'fx' ? 0 : c.margin / mk.rn,
      fee: T.fee / mk.rn + (how === 'fx' ? ((tk / mk.ru) * T.pct) / 100 / u : 0) + (g - tNet) / u };
    return { u, nzd, usd, ib, toss };
  }
  /** USD 를 NZD 로 바꿔 쓸 때: 은행(conv%) 또는 IBKR(ibFx). d = 그동안 USD 가치 변화 %(NZD 대비). 금액·비용 NZ$ */
  function spend(usd, at, u, P, d = 0) {
    const g = 1 + d / 100;
    if (at === 'bank') { const v = (usd / u) * g; return { nzd: v * (1 - P.conv / 100), conv: (v * P.conv) / 100 }; }
    const f = ibFx(usd, P.fx);
    return { nzd: ((usd - f) / u) * g, conv: (f / u) * g };
  }
  /** 보관 없이 바로 NZD 로 받을 때 통로별 결과(NZ$)와 비용 % */
  function remitCosts(krw, mk, P) {
    const C = conduits(krw, mk, P), ideal = krw / mk.rn, out = {};
    const put = (k, nzd) => { out[k] = { nzd, cost: ideal - nzd, pct: ideal > 0 ? ((ideal - nzd) / ideal) * 100 : 0 }; };
    put('nzd', C.nzd.amt); put('usd', spend(C.usd.amt, 'bank', C.u, P).nzd); put('ib', spend(C.ib.amt, 'ibkr', C.u, P).nzd); put('toss', spend(C.toss.amt, 'ibkr', C.u, P).nzd);
    return out;
  }

  const TDK = { 3: 'm3', 6: 'm6', 12: 'y1', 24: 'y2' }, UTD = { 3: 'd90', 6: 'd180', 12: 'd365', 24: 'd365' };
  /** 기간 H개월에 맞는 NZD 정기예금 최고(최소 가입액 충족) */
  function bestTd(td, H, nzd) {
    const k = TDK[H]; if (!k) return null;
    let b = null;
    for (const r of td || []) { const v = r[k]; if (v == null || (r.min != null && nzd < r.min)) continue; if (!b || v > b.rate) b = { rate: v, who: r.bank, k, min: r.min, row: r }; }
    return b;
  }
  /** 조건 없는 수시입출금(은행) 최고 */
  function bestCall(sv) {
    let b = null;
    for (const r of sv || []) { if (!r.bank || r.type !== '수시입출금' || r.rate == null) continue; if (!b || r.rate > b.rate) b = { rate: r.rate, who: r.provider, row: r }; }
    return b;
  }
  /** USD 를 NZ 은행에 H개월 둘 때 실효 연이율 최고: 외화 정기예금(최소액 충족) · 외화통장(최소액 미만 0%, 월 수수료 차감). 공식 확인(ok) 우선. kind 로 한쪽만 */
  /**
   * USD 잔액 usd 에서 가장 많이 남는 NZ 은행 USD 상품. kb = 은행 이자 세후 남는 비율(1 − 세율).
   * rate = 수수료 뺀 세전 실효 연이율, after = 세후(세금은 이자에만, 월 수수료는 그대로 빠짐: 이자 × kb − 수수료). 세후 높은 곳을 고름
   */
  function bestUsdBank(rows, usd, H, kind, kb = 1) {
    const c = [], pct = (v) => (usd > 0 ? (v / usd) * 100 : 0);
    for (const r of rows || []) {
      if (r.st === 'na') continue;
      if (r.call != null && kind !== 'td') {
        const gross = r.min != null && usd < r.min ? 0 : (usd * r.call) / 100, fee = r.fee ? (r.waive != null && usd > r.waive ? 0 : r.fee * 12) : 0;
        c.push({ who: r.bank, kind: 'call', rate: pct(gross - fee), after: pct(gross * kb - fee), nominal: r.call, st: r.st, min: r.min, fee: r.fee || 0, feeY: fee });
      }
      const k = UTD[H];
      if (kind !== 'call' && k && r.td && r.td[k] != null && !(r.tdMin != null && usd < r.tdMin)) c.push({ who: r.bank, kind: 'td', rate: r.td[k], after: r.td[k] * kb, nominal: r.td[k], st: r.st, k, min: r.tdMin });
    }
    const ok = c.filter((x) => x.st === 'ok'), pool = ok.length ? ok : c;
    return pool.length ? pool.reduce((a, b) => (b.after > a.after ? b : a)) : null;
  }

  /**
   * 송금 → H개월 보관 → NZD 로 쓰기. o = { H, tax(%), taxIb(IBKR 이자 %, 없으면 tax), taxPie(PIE %, 없으면 min(tax, 28)), d(보관 끝 USD 가치 변화 %), nav(IBKR에 함께 둘 다른 자산 US$), N(nz-banks), I(routes.ibkr) }
   * 결과(NZ$): final = ideal − kr − fee − conv + int(세후) + fx. H = 0 이면 이자·환율 변화 없이 바로 쓰는 4가지만.
   */
  /** 세후 남는 비율: b 은행 이자 · i IBKR(해외) 이자 · p PIE 상품. of(row) = 그 상품에 맞는 비율 */
  function keeps(o) {
    const t = o.tax || 0, ti = o.taxIb ?? t, tp = o.taxPie ?? Math.min(t, 28), b = 1 - t / 100, p = 1 - tp / 100;
    return { b, i: 1 - ti / 100, p, t, ti, tp, of: (row) => (row && row.pie ? p : b) };
  }
  function scenarios(krw, mk, P, o) {
    const C = conduits(krw, mk, P), u = C.u, ideal = krw / mk.rn, H = o.H || 0, yr = H / 12, d = H ? o.d || 0 : 0, I = o.I, K = keeps(o), keep = K.b;
    const rows = (o.N.usd && o.N.usd.rows) || [];
    const nzInt = (amt, w) => (w && H ? ((amt * w.rate) / 100) * yr * K.of(w.row) : 0);
    const ibRate = (amt) => (amt > 0 ? (ibInt(amt, I.usd.rate, I.usd.first, amt + (o.nav || 0), I.full) / amt) * 100 : 0);
    const ibU = (amt) => (H ? ((amt * ibRate(amt)) / 100) * yr * K.i : 0);
    const S = [];
    const td1 = bestTd(o.N.td, H, C.nzd.amt), i1 = nzInt(C.nzd.amt, td1);
    S.push({ id: 'nzd_td', cur: 'NZD', base: 'nzd', kr: C.nzd.kr, fee: C.nzd.fee, conv: 0, int: i1, fx: 0, w: td1 && { ...td1, kind: 'td' }, final: C.nzd.amt + i1 });
    if (H) {
      const call = bestCall(o.N.sv), i2 = nzInt(C.nzd.amt, call);
      S.push({ id: 'nzd_call', cur: 'NZD', base: 'nzd', kr: C.nzd.kr, fee: C.nzd.fee, conv: 0, int: i2, fx: 0, w: call && { ...call, kind: 'call' }, final: C.nzd.amt + i2 });
    }
    const ub = H ? bestUsdBank(rows, C.usd.amt, H, undefined, keep) : null, i3 = ub ? ((C.usd.amt * ub.after) / 100) * yr : 0, e3 = C.usd.amt + i3, s3 = spend(e3, 'bank', u, P, d);
    S.push({ id: 'usd_bank', cur: 'USD', base: 'usd', kr: C.usd.kr, fee: C.usd.fee, conv: s3.conv, int: i3 / u, fx: ((e3 / u) * d) / 100, w: ub, end: e3, final: s3.nzd });
    const i4 = ibU(C.ib.amt), e4 = C.ib.amt + i4, s4 = spend(e4, 'ibkr', u, P, d);
    S.push({ id: 'usd_ibkr', cur: 'USD', base: 'ib', kr: C.ib.kr, fee: C.ib.fee, conv: s4.conv, int: i4 / u, fx: ((e4 / u) * d) / 100, w: H ? { kind: 'ibkr', rate: ibRate(C.ib.amt), nominal: I.usd.rate } : null, end: e4, final: s4.nzd });
    if (H) {
      const s5 = spend(C.ib.amt, 'ibkr', u, P, 0), td5 = bestTd(o.N.td, H, s5.nzd), i5 = nzInt(s5.nzd, td5);
      S.push({ id: 'usd_ibkr_td', cur: 'NZD', base: 'ib', kr: C.ib.kr, fee: C.ib.fee, conv: s5.conv, int: i5, fx: 0, w: td5 && { ...td5, kind: 'td' }, final: s5.nzd + i5 });
    }
    const i6 = ibU(C.toss.amt), e6 = C.toss.amt + i6, s6 = spend(e6, 'ibkr', u, P, d);
    S.push({ id: 'toss_ibkr', cur: 'USD', base: 'toss', how: C.toss.how, kr: C.toss.kr, fee: C.toss.fee, conv: s6.conv, int: i6 / u, fx: ((e6 / u) * d) / 100, w: H ? { kind: 'ibkr', rate: ibRate(C.toss.amt), nominal: I.usd.rate } : null, end: e6, final: s6.nzd });
    if (H) {
      const u0 = C.nzd.amt * u, f0 = ibFx(u0, P.fx), a7 = u0 - f0, i7 = ibU(a7), e7 = a7 + i7, s7 = spend(e7, 'ibkr', u, P, d);
      S.push({ id: 'nzd_ibkr', cur: 'USD', base: 'nzd', kr: C.nzd.kr, fee: C.nzd.fee, conv: f0 / u + s7.conv, int: i7 / u, fx: ((e7 / u) * d) / 100, w: { kind: 'ibkr', rate: ibRate(a7), nominal: I.usd.rate }, end: e7, final: s7.nzd });
    }
    for (const s of S) s.net = s.final - ideal;
    return { ideal, u, C, S };
  }

  /** 같은 원화 krw 를 1년 둘 때 상품별 실효 연이율·세후 이율(after)·세후 이자(NZ$), 세후 높은 순. o = { N, I, nav(US$), tax(%), taxIb, taxPie } */
  function rateOptions(krw, mk, o) {
    const u = mk.rn / mk.ru, nzd = krw / mk.rn, usd = krw / mk.ru, nav = usd + (o.nav || 0), I = o.I, rows = (o.N.usd && o.N.usd.rows) || [];
    const K = keeps(o), td = bestTd(o.N.td, 12, nzd), call = bestCall(o.N.sv), utd = bestUsdBank(rows, usd, 12, 'td', K.b), ucall = bestUsdBank(rows, usd, 0, 'call', K.b);
    const tdAny = bestUsdBank(rows, 1e12, 12, 'td');   // 최소 금액 미달일 때 안내용
    const X = [
      { id: 'nzd_td', cur: 'NZD', rate: td ? td.rate : 0, who: td && td.who, row: td && td.row },
      { id: 'nzd_call', cur: 'NZD', rate: call ? call.rate : 0, who: call && call.who, row: call && call.row },
      { id: 'usd_td', cur: 'USD', rate: utd ? utd.rate : 0, who: (utd || tdAny || {}).who, min: (utd || tdAny || {}).min, below: !utd && !!tdAny, st: (utd || tdAny || {}).st },
      { id: 'usd_call', cur: 'USD', rate: ucall ? ucall.rate : 0, after: ucall ? ucall.after : 0, who: ucall && ucall.who, nominal: ucall && ucall.nominal, st: ucall && ucall.st, feeY: ucall ? ucall.feeY : 0 },
      { id: 'ib_usd', cur: 'USD', rate: usd > 0 ? (ibInt(usd, I.usd.rate, I.usd.first, nav, I.full) / usd) * 100 : 0, nominal: I.usd.rate, st: I.usd.st, k: Math.min(1, nav / I.full) },
      { id: 'ib_nzd', cur: 'NZD', rate: nzd > 0 ? (ibInt(nzd, I.nzd.rate, I.nzd.first, nav, I.full) / nzd) * 100 : 0, nominal: I.nzd.rate, st: I.nzd.st },
    ];
    for (const x of X) {   // 외화통장(usd_call)은 after 가 이미 세후(이자에만 세금, 월 수수료는 그대로)
      x.k = x.k ?? null; const kp = x.id.startsWith('ib_') ? K.i : K.of(x.row);
      x.tax = (1 - kp) * 100; if (x.after == null) x.after = x.rate * kp; x.year = ((x.cur === 'NZD' ? nzd : usd / u) * x.after) / 100;
    }
    return X.sort((a, b) => b.after - a.after || b.rate - a.rate);
  }
  /** IBKR USD 실효 이율이 기준 이율 target 을 처음 넘는 USD 잔액(없으면 null). 다른 자산 nav 포함 */
  function ibCross(target, I, nav = 0, max = 2e6) {
    if (!(I.usd.rate * (1 - I.usd.first / max) > target)) return null;
    let lo = I.usd.first, hi = max;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if ((ibInt(m, I.usd.rate, I.usd.first, m + nav, I.full) / m) * 100 > target) hi = m; else lo = m; }
    return hi;
  }

  /** NZD 파킹 최고(은행 · 수시입출금·보너스·노티스 — 은행 탭 '파킹통장' 순위와 같은 범위) */
  function bestPark(sv) {
    let b = null;
    for (const r of sv || []) { if (!r.bank || !['수시입출금', '보너스', '노티스'].includes(r.type) || r.rate == null) continue; if (!b || r.rate > b.rate) b = { rate: r.rate, who: r.provider, type: r.type, notice: r.notice, row: r }; }
    return b;
  }
  /**
   * 언제든 꺼내는 돈(파킹)끼리, 정기예금 빼고: 원화 금액 구간별로 IBKR 이 은행보다 나은지(세후). o = { N, I, nav(US$), tax(%), taxIb, taxPie, conv(%), fx }
   * 줄: usd = IBKR 달러 vs NZ 은행 USD 외화통장(이자만) · usd_fx = 같은 비교를 1년 뒤 NZD로 바꾸는 비용까지(NZ$)
   *     nzd = IBKR 달러 vs NZD 수시입출금(조건 없음) · park = IBKR 달러 vs NZD 파킹 최고 · ib_nzd = IBKR NZD vs NZD 수시입출금
   * 반환 rows[{ id, at(krw) → { ib, bank, who, unit }, segs: [[from, to]] IBKR 이 나은 원화 구간, never, always }]
   */
  function parkCmp(mk, o, lo = 1e6, hi = 1e9, n = 240) {
    const u = mk.rn / mk.ru, I = o.I, rows = (o.N.usd && o.N.usd.rows) || [], K = keeps(o), nav = o.nav || 0;
    const call = bestCall(o.N.sv), park = bestPark(o.N.sv), P = { conv: o.conv, fx: o.fx };
    const ibU = (usd) => (usd > 0 ? (ibInt(usd, I.usd.rate, I.usd.first, usd + nav, I.full) / usd) * 100 : 0);
    const ibN = (nzd, usdNav) => (nzd > 0 ? (ibInt(nzd, I.nzd.rate, I.nzd.first, usdNav + nav, I.full) / nzd) * 100 : 0);
    const bU = (usd) => bestUsdBank(rows, usd, 0, 'call', K.b);   // 세후(월 수수료는 세금 안 깎임)
    const D = {
      // 모두 세후 이율(%) — 은행 이자·IBKR 이자 세율이 다를 수 있음(과도기 거주자는 IBKR 해외 이자 면세 등)
      usd: (krw) => { const usd = krw / mk.ru, b = bU(usd); return { ib: ibU(usd) * K.i, bank: b ? b.after : 0, who: b && b.who, unit: '%' }; },
      usd_fx: (krw) => {
        const usd = krw / mk.ru, b = bU(usd);
        return { ib: spend(usd * (1 + (ibU(usd) / 100) * K.i), 'ibkr', u, P).nzd, bank: spend(usd * (1 + (b ? b.after : 0) / 100), 'bank', u, P).nzd, who: b && b.who, unit: 'NZ$' };
      },
      nzd: (krw) => ({ ib: ibU(krw / mk.ru) * K.i, bank: call ? call.rate * K.of(call.row) : 0, who: call && call.who, unit: '%' }),
      park: (krw) => ({ ib: ibU(krw / mk.ru) * K.i, bank: park ? park.rate * K.of(park.row) : 0, who: park && park.who, unit: '%' }),
      ib_nzd: (krw) => ({ ib: ibN(krw / mk.rn, krw / mk.ru) * K.i, bank: call ? call.rate * K.of(call.row) : 0, who: call && call.who, unit: '%' }),
    };
    const xs = []; for (let i = 0; i <= n; i++) xs.push(lo * (hi / lo) ** (i / n));
    const out = [];
    for (const id of Object.keys(D)) {
      const f = D[id], win = (x) => { const v = f(x); return v.ib - v.bank > 1e-9; };
      const segs = []; let start = null, prev = null, px = null;
      for (const x of xs) {
        const w = win(x);
        if (prev === null) { if (w) start = x; } else if (w !== prev) {
          let a = px, b = x; for (let k = 0; k < 50; k++) { const m = Math.sqrt(a * b); if (win(m) === prev) a = m; else b = m; }
          const c = Math.sqrt(a * b);
          if (w) start = c; else { segs.push([start, c]); start = null; }
        }
        prev = w; px = x;
      }
      if (start !== null) segs.push([start, hi]);
      out.push({ id, at: f, segs, never: !segs.length, always: segs.length === 1 && segs[0][0] <= lo && segs[0][1] >= hi });
    }
    return { lo, hi, rows: out, call, park, tax: K.t, taxIb: K.ti };
  }

  const api = { tt, ibFx, ibInt, conduits, spend, remitCosts, bestTd, bestCall, bestUsdBank, keeps, scenarios, rateOptions, ibCross, bestPark, parkCmp };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.FXRoutes = api;

  // ── 화면 ──
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pc = (v, dg = 2) => `${Number(v).toFixed(dg)}%`;
  const nz0 = (v) => `NZ$${Math.round(v).toLocaleString('en-NZ')}`;
  const us0 = (v) => `US$${Math.round(v).toLocaleString('en-US')}`;
  const sg = (v) => `${v >= 0 ? '+' : '−'}NZ$${Math.abs(Math.round(v)).toLocaleString('en-NZ')}`;
  const won = (v) => { const k = root.NumFmt && NumFmt.ko ? NumFmt.ko(v) : ''; return k ? `₩${k.replace(/ 원$/, '').replace(/원$/, '')}` : `₩${Math.round(v).toLocaleString('ko-KR')}`; };
  const parse = (s) => (root.NumFmt && NumFmt.parse ? NumFmt.parse(s) : Number(String(s).replace(/[^\d.]/g, '')));
  const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
  const fitW = (box, max) => Math.max(330, Math.min(max, (box && box.clientWidth ? box.clientWidth : max) - 4));
  const KEY = 'fx.routes.v1';
  // 세율: 은행 탭 '🧾 이자 세율'(taxrate.js)이 내 정보로 계산(은행 이자·IBKR 해외 이자·PIE 따로). 없으면 예전 st.tax
  const TX = () => (root.FXTax ? root.FXTax.get() : { bank: st.tax, pie: Math.min(st.tax, 28), ibkr: st.tax });
  const tOpt = () => { const t = TX(); return { tax: t.bank, taxIb: t.ibkr, taxPie: t.pie }; };
  const taxTxt = () => { const t = TX(); return t.ibkr === t.bank ? `세율 ${t.bank}%` : `은행 이자 ${t.bank}% · IBKR 이자 ${t.ibkr}%`; };
  const taxField = (id) => (root.FXTax ? root.FXTax.field(id) : `<label class="rt-tx">이자 세율 (NZ)<select id="${id}">${[10.5, 17.5, 30, 33, 39].map((v) => `<option value="${v}"${v === st.tax ? ' selected' : ''}>${v}%</option>`).join('')}</select></label>`);
  const HS = [[0, '바로 씀'], [3, '3개월'], [6, '6개월'], [12, '1년'], [24, '2년']];
  const CHIPS = [[1e7, '1천만'], [5e7, '5천만'], [1e8, '1억'], [3e8, '3억'], [1e9, '10억']];
  const ST = { ok: ['✓', '공식 확인'], srch: ['◐', '공식 페이지를 검색으로 확인'], mid: ['◐', '기사·2차 자료'], est: ['≈', '추정·가정'] };
  const stTag = (s) => (ST[s] ? `<i class="rt-st ${esc(s)}" title="${esc(ST[s][1])}">${ST[s][0]} ${esc(ST[s][1])}</i>` : '');

  let st = { amt: 100000000, H: 12, pu: null, pn: null, d: 0, tax: 33, nav: 0 };
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && typeof s === 'object') st = { ...st, ...s }; } catch (e) { /* 저장 불가 */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* 저장 불가 */ } };
  // 원화 금액은 맨 위 막대(send.js)와 같은 값. 여기서 바꿔도 막대가 같이 바뀐다
  const save = () => { keep(); root.FXSend?.set({ krw: st.amt }); };
  if (root.FXSend) st.amt = root.FXSend.get().krw;
  let R = null, K = null, N = null, FX = null, loading = false, drawn = false;

  const mkt = () => { const rn = FX && FX.pairs && FX.pairs.KRW && FX.pairs.KRW.last, u = FX && FX.pairs && FX.pairs.USD && FX.pairs.USD.last; return rn && u ? { rn, ru: rn / u, u, date: FX.pairs.KRW.date } : null; };
  function params() {
    const r = K.remit, k = R.kr, rv = r.recv.find((x) => x.bank === 'ANZ') || { fee: R.nz.recv };
    return {
      nzd: { spread: r.spread_pct, pref: st.pn ?? k.pref.nzd, fixed: k.fixed, mid: r.mid_fee_nzd, recv: rv.fee, free: rv.free_under || 0 },
      usd: { spread: k.usd_spread, pref: st.pu ?? k.pref.usd, fixed: k.fixed, mid: k.mid_usd, recv: R.nz.recv },
      conv: R.nz.conv, fx: R.ibkr.fx,
      toss: { pct: k.toss.pct, fee: today() <= k.toss.free_until ? 0 : k.toss.fee, pref: k.toss.pref, mid: k.toss.mid },
    };
  }
  const opt = () => ({ H: st.H, ...tOpt(), d: st.d, nav: st.nav, N, I: R.ibkr });
  /** 지난 2년 같은 보관 기간 동안 USD 를 들고 있었을 때 환율만의 손익 범위(%) */
  function fxRange(H) {
    const F = root.FXNzBanks, s = FX && FX.series;
    if (!H || !F || !F.fxHold || !s || !s.d) return null;
    return F.fxHold(s.d, s.USD, Math.round((H * 365) / 12));
  }

  // 시나리오 이름·단계 (H = 0 이면 바로 쓰는 경우)
  function nameOf(s, H) {
    const tdL = (w) => (w ? `${w.who} ${w.k === 'y1' ? '1년' : w.k === 'y2' ? '2년' : w.k === 'm6' ? '6개월' : w.k === 'm3' ? '3개월' : ''} 정기 ${pc(w.rate)}` : '정기예금');
    switch (s.id) {
      case 'nzd_td': return H ? ['NZD로 보내 NZ 정기예금', `한국 은행 NZD 송금 → ${tdL(s.w)}`] : ['NZD로 보내 바로 쓰기', '한국 은행 NZD 송금 → NZ 은행'];
      case 'nzd_call': return ['NZD로 보내 NZ 수시 통장', `한국 은행 NZD 송금 → ${s.w ? `${s.w.who} 수시 ${pc(s.w.rate)}` : '수시 통장'}`];
      case 'usd_bank': return H ? ['USD로 보내 NZ 은행 USD 예금', `한국 은행 USD 송금 → ${s.w ? `${s.w.who} USD ${s.w.kind === 'td' ? '정기' : '외화통장'} ${pc(s.w.rate)}` : 'USD 외화예금'} → 쓸 때 NZ 은행에서 NZD로`] : ['USD로 보내 NZ 은행에서 환전', '한국 은행 USD 송금 → NZ 은행이 NZD로 바꿔 입금'];
      case 'usd_ibkr': return H ? ['USD로 보내 IBKR에 달러 보관', `한국 은행 USD 송금 → IBKR 달러 현금(실효 ${pc((s.w && s.w.rate) || 0)}) → 쓸 때 IBKR에서 NZD로 → NZ 은행`] : ['USD로 보내 IBKR에서 환전', '한국 은행 USD 송금 → IBKR에서 NZD로 → NZ 은행 출금'];
      case 'usd_ibkr_td': return ['USD → IBKR 환전 → NZ 정기예금', `한국 은행 USD 송금 → IBKR에서 바로 NZD로 → ${tdL(s.w)}`];
      case 'toss_ibkr': return H ? ['토스뱅크 USD → IBKR 달러 보관', `토스뱅크 ${s.how === 'fx' ? '외화통장' : '원화통장'}에서 USD 송금 → IBKR 달러 현금 → 쓸 때 NZD로`] : ['토스뱅크 USD → IBKR에서 환전', `토스뱅크 ${s.how === 'fx' ? '외화통장' : '원화통장'}에서 USD 송금 → IBKR에서 NZD로 → NZ 은행`];
      case 'nzd_ibkr': return ['NZD로 보낸 뒤 IBKR에서 달러로', `한국 은행 NZD 송금 → NZ 은행 → IBKR(국내 이체) → 달러 현금 → 쓸 때 NZD로`];
      default: return [s.id, ''];
    }
  }
  const CONDS = [['nzd', 'NZD 직송', 'n', ''], ['ib', 'USD → IBKR → NZD', 'u', ''], ['toss', '토스 USD → IBKR → NZD', 'u', '2 4'], ['usd', 'USD → NZ 은행 환전', 'u', '7 4']];

  // ── 🧭 송금 경로 시나리오 ──
  // 틀(제목·입력·곡선 자리·표 자리·주의·출처)은 rtView, 결과(결론 문장·순위 막대·곡선·표)는 rtOut.
  // 우대율·환율 가정 슬라이더는 끄는 동안(input)에도 순위가 바로 바뀌고, 놓으면(change) 저장하고 결론 문장도 바꿈(끄는 중 위쪽 글이 바뀌어 슬라이더가 밀리지 않게).
  function rtView() {
    const box = $('#rt-panel'); if (!box) return;
    const mk = mkt();
    if (!mk) { box.innerHTML = '<h2>🧭 송금 경로 시나리오</h2><p class="hint">환율을 불러오는 중…</p>'; return; }
    const P = params(), H = st.H, pu = P.usd.pref, pn = P.nzd.pref;
    box.innerHTML = `<div class="nb-hd"><div><h2>🧭 원화 → 뉴질랜드: 경로별 시나리오 <span class="hint">송금 → 보관 → NZD로 쓰기</span></h2><p class="nb-lead" id="rt-lead" aria-live="polite"></p></div></div>
      <div class="rt-ctl">
        <div class="rt-amtw"><label class="rt-amt">보낼 원화<input id="rt-amt" type="text" inputmode="numeric" autocomplete="off" data-num value="${Math.round(st.amt).toLocaleString('en-US')}"><small class="nb-amt-ko" id="rt-amt-ko">${esc(won(st.amt))} · 약 ${us0(st.amt / mk.ru)} · ${nz0(st.amt / mk.rn)}</small></label>
        <div class="rt-chips" role="group" aria-label="금액 빠르게 고르기">${CHIPS.map(([v, l]) => `<button type="button" data-rta="${v}" aria-pressed="${v === st.amt}">${l}</button>`).join('')}</div></div>
        <div class="rt-f"><span>보관 기간</span><div class="seg" role="group" aria-label="보관 기간">${HS.map(([h, l]) => `<button type="button" data-rth="${h}" aria-pressed="${h === H}">${l}</button>`).join('')}</div></div>
        ${taxField('rt-tax')}
        <label class="rt-sl">한국 은행 USD 송금 우대율 <b id="rt-pu-v">${pu}%</b><input id="rt-pu" type="range" min="0" max="100" step="10" value="${pu}"></label>
        <label class="rt-sl">NZD 송금 우대율 <b id="rt-pn-v">${pn}%</b><input id="rt-pn" type="range" min="0" max="100" step="10" value="${pn}"></label>
        <label class="rt-sl${H ? '' : ' off'}">보관 끝 USD 가치 변화 가정 (NZD 대비) <b id="rt-d-v">${st.d > 0 ? '+' : ''}${st.d}%</b><input id="rt-d" type="range" min="-10" max="10" step="1" value="${st.d}"${H ? '' : ' disabled'}></label>
      </div>
      <div id="rt-out"></div>
      <h3 class="nb-uh">송금 비용만 — 금액별 <small>보관 없이 바로 NZD로 받을 때 · 비용 %</small></h3>
      <div class="nb-ukey">${CONDS.map(([k, l, c, dash]) => `<span class="nb-key"><i class="ln ${c}${dash ? (dash === '2 4' ? ' dt' : ' ds') : ''}"></i>${esc(l)}</span>`).join('')}</div>
      <div class="nb-fig rt-cv" id="rt-curve"></div>
      <details class="vt"><summary>시나리오별 비용·이자 표 · 가정</summary><div id="rt-tblw"></div></details>
      <h3 class="nb-uh">꼭 확인할 것</h3><ul class="pnotes">${R.notes.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      <details class="kb-src"><summary>출처 (${R.sources.length}) · ${esc(R.checked)} 확인</summary><ol>${R.sources.map((s) => `<li><a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.t)}</a></li>`).join('')}</ol></details>`;
    rtWire(box);
    rtOut(true);
  }

  function rtOut(withLead) {
    const box = $('#rt-panel'), out = $('#rt-out'), mk = mkt(); if (!box || !out || !mk) return;
    const P = params(), H = st.H, res = scenarios(st.amt, mk, P, opt()), S = res.S.slice().sort((a, b) => b.final - a.final);
    const rc = remitCosts(st.amt, mk, P), cheap = Object.entries(rc).sort((a, b) => b[1].nzd - a[1].nzd)[0];
    const cName = (k) => (CONDS.find((c) => c[0] === k) || [k, k])[1];
    const best = S[0], bn = nameOf(best, H)[0], fr = fxRange(H);
    // 환율 범위(USD 들고 있는 시나리오): 지난 2년 같은 기간의 최저·최고 변화를 넣어 다시 계산
    const band = {};
    if (fr && H) {
      const lo = scenarios(st.amt, mk, P, { ...opt(), d: fr.lo }).S, hi = scenarios(st.amt, mk, P, { ...opt(), d: fr.hi }).S;
      for (const s of res.S) if (s.cur === 'USD') band[s.id] = [lo.find((x) => x.id === s.id).net, hi.find((x) => x.id === s.id).net];
    }
    const nzdOnly = rc.nzd, ibOnly = rc.ib, diff = ibOnly.nzd - nzdOnly.nzd;
    const lead = `${esc(won(st.amt))}을 ${H ? `${HS.find((h) => h[0] === H)[1]} 뒤` : '바로'} 뉴질랜드에서 NZD로 쓴다면 <b>${esc(bn)}</b>이 가장 많이 남아요: 약 <b>${nz0(best.final)}</b>(시장 환율로 바로 바꾼 ${nz0(res.ideal)} 대비 ${sg(best.net)}).`
      + ` 송금 비용만 보면 <b>${esc(cName(cheap[0]))}</b>가 ${pc(cheap[1].pct)}로 가장 싸요.`
      + (Math.abs(diff) < res.ideal * 0.0015 ? ` 우대율이 같으면 NZD 직송과 USD → IBKR 경로는 비용 차이가 ${nz0(Math.abs(diff))}로 거의 같아요.` : diff > 0 ? ` USD → IBKR 경로가 NZD 직송보다 ${nz0(diff)} 싸요(USD 우대 ${P.usd.pref}% · NZD 우대 ${P.nzd.pref}% 가정).` : ` NZD 직송이 USD → IBKR 경로보다 ${nz0(-diff)} 싸요(우대율 USD ${P.usd.pref}% · NZD ${P.nzd.pref}% 가정).`)
      + ` NZ 은행에서 USD를 NZD로 바꾸면 약 ${pc(R.nz.conv, 1)}가 더 들어 가장 비싸요.`
      + (best.cur === 'USD' && band[best.id] ? ` 다만 이 결과는 USD로 들고 있는 동안 환율이 그대로일 때예요. 지난 2년 같은 기간 환율만으로 ${sg(band[best.id][0] - best.net)} ~ ${sg(band[best.id][1] - best.net)}가 흔들렸어요.` : '');

    // 막대 눈금: 왼쪽 = 비용(+환율 손실), 오른쪽 = 세후 이자(+환율 이익). 환율 범위(수염)는 눈금에 넣지 않고 넘치면 끝을 화살표로 자름
    let Lm = 1, Rm = 1;
    for (const s of S) {
      Lm = Math.max(Lm, s.kr + s.fee + s.conv + Math.max(0, -s.fx), -s.net);
      Rm = Math.max(Rm, s.int + Math.max(0, s.fx), s.net);
    }
    Lm *= 1.12; Rm *= 1.12;
    const span = Lm + Rm, X = (v) => ((Math.max(-Lm, Math.min(Rm, v)) + Lm) / span) * 100, z = X(0);
    const seg = (a, b, cls, tip) => (Math.abs(b - a) < 1e-9 ? '' : `<i class="${cls}" style="left:${Math.min(X(a), X(b)).toFixed(2)}%;width:${Math.abs(X(b) - X(a)).toFixed(2)}%" title="${esc(tip)}"></i>`);
    const rows = S.map((s, i) => {
      const [nm, steps] = nameOf(s, H);
      const l1 = -s.kr, l2 = l1 - s.fee, l3 = l2 - s.conv, l4 = l3 - Math.max(0, -s.fx), r1 = s.int, r2 = r1 + Math.max(0, s.fx);
      const cur = s.cur === 'USD' ? 'u' : 'n', bd = band[s.id];
      const outer = l4 < l3 ? 'f' : l3 < l2 ? 'c3' : l2 < l1 ? 'c2' : 'c1';
      const parts = [seg(0, l1, `c1${outer === 'c1' ? ' le' : ''}`, `한국 환전 마진 ${nz0(s.kr)}`), seg(l1, l2, `c2${outer === 'c2' ? ' le' : ''}`, `수수료 ${nz0(s.fee)}`),
        seg(l2, l3, `c3${outer === 'c3' ? ' le' : ''}`, `${s.cur === 'USD' && s.id === 'usd_bank' ? 'NZ 은행 환전 마진(추정)' : 'IBKR 환전'} ${nz0(s.conv)}`), seg(l3, l4, `f ${cur} le`, `환율 변화 가정 ${sg(s.fx)}`),
        seg(0, r1, `g ${cur}${r2 > r1 ? '' : ' re'}`, `세후 이자 ${nz0(s.int)}`), seg(r1, r2, `f ${cur} re`, `환율 변화 가정 ${sg(s.fx)}`)].join('');
      return `<div class="rt-r${i === 0 ? ' top' : ''}" data-i="${esc(s.id)}" tabindex="0">
        <div class="rt-n"><b>${i + 1}. ${esc(nm)}</b><small>${esc(steps)}</small></div>
        <div class="rt-v"><b>${sg(s.net)}</b><small>${nz0(s.final)}</small></div>
        <div class="rt-b">${bd ? `<span class="wk${bd[0] < -Lm ? ' cl' : ''}${bd[1] > Rm ? ' cr' : ''}" style="left:${X(bd[0]).toFixed(2)}%;width:${(X(bd[1]) - X(bd[0])).toFixed(2)}%"></span>` : ''}<span class="z" style="left:${z.toFixed(2)}%"></span>${parts}<u style="left:${X(s.net).toFixed(2)}%"></u></div>
      </div>`;
    }).join('');
    if (withLead) $('#rt-lead').innerHTML = lead;
    out.innerHTML = `<h3 class="nb-uh">${H ? `${HS.find((h) => h[0] === H)[1]} 뒤 NZD로 쓸 때 남는 돈` : '바로 NZD로 받을 때 남는 돈'} <small>시장 환율로 바로 바꾼 ${nz0(res.ideal)} 대비 · 많이 남는 순</small></h3>
      <div class="nb-ukey rt-key"><span class="nb-key"><i class="c1"></i>한국 환전 마진</span><span class="nb-key"><i class="c2"></i>수수료(한국·중개·수취)</span><span class="nb-key"><i class="c3"></i>현지 환전(NZ 은행은 추정)</span>${H ? '<span class="nb-key"><i class="g n"></i>세후 이자(NZD 보관)</span><span class="nb-key"><i class="g u"></i>세후 이자(USD 보관)</span>' : ''}${H && st.d ? '<span class="nb-key"><i class="f u"></i>환율 변화 가정</span>' : ''}<span class="nb-key"><i class="tick"></i>남는 돈(순)</span>${Object.keys(band).length ? '<span class="nb-key"><i class="wkk"></i>지난 2년 같은 기간 환율 범위(화살표 = 그림 밖까지)</span>' : ''}</div>
      <div class="rt-dv nb-fig" role="list" aria-label="시나리오별 결과">${rows}<div class="rt-tip nb-tip" hidden></div></div>`;
    $('#rt-tblw').innerHTML = rtTable(res, S, P, mk, band);
    rtCurve(mk, P);
    rtTips(out, S, band);
  }

  function rtTable(res, S, P, mk, band) {
    const H = st.H, k = R.kr, I = R.ibkr;
    const rows = S.map((s) => {
      const [nm, steps] = nameOf(s, H), w = s.w;
      const where = !H ? '—' : w ? (w.kind === 'ibkr' ? `IBKR 실효 ${pc(w.rate)} (공시 ${pc(w.nominal)})` : `${esc(w.who)} ${pc(w.rate)}`) : '—';
      return `<tr><td><b>${esc(nm)}</b><br><small>${esc(steps)}</small></td><td class="r num">−${nz0(s.kr)}</td><td class="r num">−${nz0(s.fee)}</td><td class="r num">−${nz0(s.conv)}</td><td class="r num">${H ? `+${nz0(s.int)}` : '—'}<br><small>${where}</small></td>${st.d && H ? `<td class="r num">${s.cur === 'USD' ? sg(s.fx) : '—'}</td>` : ''}<td class="r num"><b>${nz0(s.final)}</b><br><small>${sg(s.net)}${band[s.id] ? ` · 환율 범위 ${sg(band[s.id][0])}~${sg(band[s.id][1])}` : ''}</small></td></tr>`;
    }).join('');
    const A = [
      `NZD 송금: 송금 환율이 매매기준율보다 ${pc(P.nzd.spread, 1)} 높고 우대 ${P.nzd.pref}% → 실제 마진 ${pc((P.nzd.spread * (100 - P.nzd.pref)) / 100)}. 수수료 ${P.nzd.fixed.toLocaleString('ko-KR')}원 · 중개 NZ$${P.nzd.mid}(가정) · 수취 NZ$${P.nzd.recv}(ANZ).`,
      `USD 송금: ${k.usd_spread_note} 우대 ${P.usd.pref}% → 실제 마진 ${pc((P.usd.spread * (100 - P.usd.pref)) / 100)}. ${k.pref_note}`,
      `수수료: ${k.fixed_note}. ${k.mid_usd_note}`,
      `NZ 은행 환전: ${R.nz.conv_note}`,
      `IBKR: 환전 ${I.fx.bp}bp(최소 US$${I.fx.min}) + 호가 ${I.fx.slip}%(가정). ${I.fx.note} 입금 수수료 없음. ${I.wd.note}`,
      `IBKR 이자: USD 첫 US$${I.usd.first.toLocaleString('en-US')} 0%, 초과분 ${pc(I.usd.rate)}(${esc(I.usd.asof)} · 기준금리 −${I.usd.sp}%p), 계좌 총자산 US$${(I.full / 1000).toFixed(0)}k 미만이면 비율만큼 감액. ${I.usd.note} NZD는 첫 NZ$${I.nzd.first.toLocaleString('en-NZ')} 0%, 초과분 ${pc(I.nzd.rate, 3)}.`,
      `토스뱅크: ${k.toss.note}`,
      `이자는 단리로 ${H ? `${H}개월` : '0개월'} 계산하고 세금(${taxTxt()} — 은행 탭 '🧾 이자 세율' 기준)을 뺐어요. 정기예금은 기간에 맞는 은행별 최고 금리, 수시 통장은 조건 없는 최고 금리(보너스 통장 제외).`,
    ];
    return `<div class="tbl"><table class="rt-tbl"><thead><tr><th>시나리오</th><th class="r">한국 환전</th><th class="r">수수료</th><th class="r">현지 환전</th><th class="r">세후 이자</th>${st.d && H ? '<th class="r">환율 가정</th>' : ''}<th class="r">남는 NZD</th></tr></thead><tbody>${rows}</tbody></table></div>
      <ul class="pnotes">${A.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
  }

  function rtWire(box) {
    const amt = $('#rt-amt', box);
    amt.addEventListener('change', () => { const v = parse(amt.value); if (v >= 100000) { st.amt = Math.min(v, 5e10); save(); renderAll(); $('#rt-amt')?.focus(); } });
    box.querySelectorAll('[data-rta]').forEach((b) => b.addEventListener('click', () => { st.amt = +b.dataset.rta; save(); renderAll(); }));
    box.querySelectorAll('[data-rth]').forEach((b) => b.addEventListener('click', () => { st.H = +b.dataset.rth; save(); rtView(); $(`[data-rth="${st.H}"]`)?.focus(); }));
    let raf = 0;
    for (const [id, key, f] of [['rt-pu', 'pu', (v) => `${v}%`], ['rt-pn', 'pn', (v) => `${v}%`], ['rt-d', 'd', (v) => `${v > 0 ? '+' : ''}${v}%`]]) {
      const el = $(`#${id}`, box);
      el.addEventListener('input', () => {
        $(`#${id}-v`, box).textContent = f(+el.value); st[key] = +el.value;
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; rtOut(false); });
      });
      el.addEventListener('change', () => { st[key] = +el.value; save(); rtOut(true); });
    }
    if (!root.FXTax) $('#rt-tax', box).addEventListener('change', (e) => { st.tax = +e.target.value; save(); renderAll(); $('#rt-tax')?.focus(); });
  }

  function rtTips(out, S, band) {
    const tip = $('.rt-tip', out), dv = $('.rt-dv', out);
    // 막대 툴팁: 비용·이자 내역
    const show = (row) => {
      const s = S.find((x) => x.id === row.dataset.i); if (!s) return;
      const [nm] = nameOf(s, st.H), bd = band[s.id];
      tip.innerHTML = `<b>${esc(nm)}</b><div><span>한국 환전 마진</span><span>−${nz0(s.kr)}</span></div><div><span>수수료</span><span>−${nz0(s.fee)}</span></div>${s.conv ? `<div><span>현지 환전</span><span>−${nz0(s.conv)}</span></div>` : ''}${st.H ? `<div><span>세후 이자</span><span>+${nz0(s.int)}</span></div>` : ''}${s.fx ? `<div><span>환율 변화 가정</span><span>${sg(s.fx)}</span></div>` : ''}<div><span>남는 돈</span><span><b style="display:inline">${nz0(s.final)}</b></span></div>${bd ? `<div><span>환율 범위</span><span>${sg(bd[0])} ~ ${sg(bd[1])}</span></div>` : ''}`;
      tip.hidden = false;
      const r = row.getBoundingClientRect(), p = dv.getBoundingClientRect();
      tip.style.top = `${r.bottom - p.top + 4}px`; tip.style.left = `${Math.max(0, Math.min(p.width - 230, 8))}px`;
    };
    dv.querySelectorAll('.rt-r').forEach((row) => {
      row.addEventListener('pointerenter', () => show(row)); row.addEventListener('focus', () => show(row));
      row.addEventListener('pointerleave', () => { tip.hidden = true; }); row.addEventListener('blur', () => { tip.hidden = true; });
    });
  }

  // 금액별 송금 비용 곡선(로그 축): 통로 4개
  function rtCurve(mk, P) {
    const box = $('#rt-curve'); if (!box) return;
    const W = fitW(box, 960), Hh = 220, m = { l: 40, r: 14, t: 10, b: 30 }, pw = W - m.l - m.r, ph = Hh - m.t - m.b;
    const x0 = Math.log10(1e6), x1 = Math.log10(1e9), xs = [];
    for (let e = 6; e <= 9.0001; e += 0.05) xs.push(10 ** e);
    const Y = xs.map((v) => remitCosts(v, mk, P));
    let ymax = Math.min(8, Math.ceil(Math.max(...CONDS.map(([k]) => Y[0][k].pct)) + 0.5));
    if (ymax > 4 && ymax % 2) ymax += 1;
    const X = (v) => m.l + ((Math.log10(v) - x0) / (x1 - x0)) * pw, Yp = (p) => m.t + ph - (Math.min(p, ymax) / ymax) * ph;
    const path = (k) => xs.map((v, i) => `${i ? 'L' : 'M'}${X(v).toFixed(1)},${Yp(Y[i][k].pct).toFixed(1)}`).join('');
    const yt = []; for (let p = 0; p <= ymax; p += ymax > 4 ? 2 : 1) yt.push(p);
    const xt = [[1e6, '100만'], [1e7, '1천만'], [1e8, '1억'], [1e9, '10억']];
    const cur = Math.min(1e9, Math.max(1e6, st.amt)), cy = remitCosts(cur, mk, P), lim = 100000 * mk.ru;
    box.innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" width="100%" role="img" aria-label="금액별 송금 비용 %">
      ${yt.map((p) => `<line x1="${m.l}" x2="${W - m.r}" y1="${Yp(p)}" y2="${Yp(p)}" stroke="var(--line)" stroke-width="1"/><text class="ax" x="${m.l - 6}" y="${Yp(p) + 4}" text-anchor="end">${p}%</text>`).join('')}
      ${xt.map(([v, l]) => `<text class="ax" x="${X(v)}" y="${Hh - 10}" text-anchor="${v === 1e6 ? 'start' : v === 1e9 ? 'end' : 'middle'}">${l}</text>`).join('')}
      <line x1="${X(lim)}" x2="${X(lim)}" y1="${m.t}" y2="${m.t + ph}" stroke="var(--line)" stroke-dasharray="2 3"/><text class="ax" x="${X(lim) + 3}" y="${m.t + 10}">무증빙 연 US$10만</text>
      <line x1="${X(cur)}" x2="${X(cur)}" y1="${m.t}" y2="${m.t + ph}" stroke="var(--muted)" stroke-dasharray="3 3"/>
      ${CONDS.map(([k, , c, dash]) => `<path d="${path(k)}" fill="none" stroke="var(--c-${c === 'n' ? 'nzd' : 'usd'})" stroke-width="2"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linejoin="round"/>`).join('')}
      ${CONDS.map(([k, , c]) => `<circle cx="${X(cur)}" cy="${Yp(cy[k].pct)}" r="4" fill="var(--c-${c === 'n' ? 'nzd' : 'usd'})" stroke="var(--surface)" stroke-width="2"/>`).join('')}
      <line class="hl" x1="0" x2="0" y1="${m.t}" y2="${m.t + ph}" stroke="var(--ink)" stroke-width="1" style="display:none"/>
      <rect x="${m.l}" y="${m.t}" width="${pw}" height="${ph}" fill="transparent"/>
    </svg><div class="nb-tip" hidden></div>`;
    const svg = box.querySelector('svg'), tip = box.querySelector('.nb-tip'), hl = svg.querySelector('.hl');
    const tipFor = (v, q) => `<b>${esc(won(v))} 보낼 때</b>${CONDS.map(([k, l]) => ({ k, l, p: q[k].pct, c: q[k].cost })).sort((a, b) => a.p - b.p).map((r) => `<div><span>${esc(r.l)}</span><span>${pc(r.p)} · ${nz0(r.c)}</span></div>`).join('')}`;
    const move = (e) => {
      const pt = svg.getBoundingClientRect(), sx = ((e.clientX - pt.left) / pt.width) * W;
      if (sx < m.l || sx > W - m.r) { hl.style.display = 'none'; tip.hidden = true; return; }
      const v = 10 ** (x0 + ((sx - m.l) / pw) * (x1 - x0)), r = Math.round(v / 10 ** Math.floor(Math.log10(v) - 1)) * 10 ** Math.floor(Math.log10(v) - 1);
      hl.setAttribute('x1', sx); hl.setAttribute('x2', sx); hl.style.display = '';
      tip.innerHTML = tipFor(r, remitCosts(r, mk, P)); tip.hidden = false;
      const left = (sx / W) * pt.width; tip.style.top = '8px'; tip.style.left = `${Math.min(Math.max(left + 12, 0), pt.width - 240)}px`;
    };
    svg.addEventListener('pointermove', move); svg.addEventListener('pointerleave', () => { hl.style.display = 'none'; tip.hidden = true; });
  }

  // ── 📈 은행 이자 vs IBKR 예치금 이자 ──
  const OPT = {
    nzd_td: ['NZD 1년 정기예금', '최고 금리 은행'], nzd_call: ['NZD 수시 통장', '조건 없는 최고 금리'],
    usd_td: ['USD 1년 정기예금', 'NZ 은행 외화 정기'], usd_call: ['USD 외화통장', 'NZ 은행 수시(확인된 값)'],
    ib_usd: ['IBKR 달러 현금', '첫 US$1만 무이자 · 총자산 US$10만 미만 감액'], ib_nzd: ['IBKR NZD 현금', '첫 NZ$1.5만 무이자'],
  };
  const DASH = { nzd_td: '', nzd_call: '6 4', usd_td: '6 4', usd_call: '2 4', ib_usd: '', ib_nzd: '2 4' };
  function ibView() {
    const box = $('#ib-panel'); if (!box) return;
    const mk = mkt();
    if (!mk) { box.innerHTML = '<h2>📈 은행 이자 vs IBKR 예치금 이자</h2><p class="hint">환율을 불러오는 중…</p>'; return; }
    const o = { N, I: R.ibkr, nav: st.nav, ...tOpt() }, X = rateOptions(st.amt, mk, o), by = (id) => X.find((x) => x.id === id), T = TX();
    const I = R.ibkr, usd = st.amt / mk.ru, nzd = st.amt / mk.rn, ib = by('ib_usd'), utd = by('usd_td'), ucall = by('usd_call'), ntd = by('nzd_td'), ncall = by('nzd_call'), inz = by('ib_nzd');
    const kPct = Math.round(((ib.rate / I.usd.rate) || 0) * 100);
    const pk = parkCmp(mk, { N, I, nav: st.nav, ...tOpt(), conv: R.nz.conv, fx: I.fx }), pr = (id) => pk.rows.find((r) => r.id === id);
    const from = (id) => { const r = pr(id); return r.never ? null : r.segs[0][0] <= pk.lo ? 0 : r.segs[0][0]; };
    const fUsd = from('usd'), fFx = from('usd_fx'), fNzd = from('nzd');
    const amtB = (v) => `<b>${esc(won(r3(v)))}(${us0(r3(v / mk.ru))})</b>`, upto = esc(won(pk.hi));
    let lead = `${esc(won(st.amt))}(약 ${us0(usd)})을 IBKR에 달러로 두면 실효 이자는 <b>${pc(ib.rate)}</b>예요(공시 ${pc(I.usd.rate)}의 ${kPct}%: 첫 US$1만은 이자가 없고 계좌 총자산이 US$10만 미만이면 그 비율만큼 깎여요).`
      + (T.ibkr !== T.bank ? ` 세금은 은행 이자 ${T.bank}%, IBKR 이자 ${T.ibkr}%${T.ibkr === 0 ? '(과도기 거주자 해외 이자 면세)' : ''}로 달라서 아래는 모두 세후로 비교했어요.` : '')
      + ` <b>언제든 꺼내는 돈(파킹)끼리</b> 보면 IBKR 달러 이자가 NZ 은행 USD 외화통장보다 많아지는 건 ${fUsd === 0 ? '모든 금액이에요' : fUsd == null ? `${upto}까지 없어요` : `${amtB(fUsd)}부터예요`}.`;
    if (fFx === 0 && fUsd !== 0) lead += ` 다만 1년 뒤 NZD로 바꿀 돈이면 환전 비용 차이(NZ 은행 약 ${pc(R.nz.conv, 1)} 추정 vs IBKR 약 0.02%)가 이자 차이보다 커서 금액과 상관없이 IBKR이 더 남아요.`;
    else if (fFx != null && fFx !== fUsd) lead += ` 1년 뒤 NZD로 바꿀 돈이면 환전 비용까지 쳐서 ${amtB(fFx)}부터 IBKR이 더 남아요.`;
    if (pk.call) lead += fNzd == null ? ` NZD 수시입출금(${esc(pk.call.who)} ${pc(pk.call.rate)})보다는 ${upto}까지 늘 낮아요.` : ` NZD 수시입출금(${esc(pk.call.who)} ${pc(pk.call.rate)})보다 많아지는 건 ${fNzd === 0 ? '모든 금액' : `${amtB(fNzd)}부터`}지만 달러라 환율 위험이 있어요.`;
    lead += Math.max(ntd.rate || 0, utd.rate || 0) > ib.rate
      ? ` 묶어 둘 수 있는 돈이면 NZ 은행 정기예금(NZD ${esc(ntd.who || '')} ${pc(ntd.rate)} · USD ${utd.rate > 0 ? `${esc(utd.who)} ${pc(utd.rate)}` : `최소 ${us0(utd.min || 10000)}부터`})이 더 높아요.`
      : ' 지금 금액에선 IBKR이 NZ 은행 1년 정기예금보다도 높아요.';
    lead += ` IBKR에 NZD로 두면 ${pc(inz.rate)}로 사실상 이자가 없어요.`;
    const top = X[0];
    const kpi = (x, label, sub) => `<div class="nb-k${x === top ? ' acc' : ''}"><span>${esc(label)}</span><b>${pc(x.rate)}</b><small>${sub}</small></div>`;
    const yearTip = (x) => `${nz0(x.year)}/년 (세후)`;
    const maxR = Math.max(...X.map((x) => x.rate), 0.5);
    const bars = X.map((x) => {
      const [nm, sub] = OPT[x.id], hz = x.st && x.st !== 'ok' ? ' rt-hz' : '';
      const who = x.id === 'ib_usd' ? `공시 ${pc(x.nominal)} × ${Math.round((x.k || 0) * 100)}% 적용` : x.id === 'ib_nzd' ? `공시 ${pc(x.nominal, 3)}` : x.below ? `최소 ${us0(x.min || 10000)} 미만이라 가입 불가 (${esc(x.who || '')})` : x.who ? esc(x.who) : '';
      return `<div class="nb-row r3 rt-ir"><div class="n">${esc(nm)} <i class="rt-cur ${x.cur === 'USD' ? 'u' : 'n'}">${x.cur}</i><small>${who}${who ? ' · ' : ''}${esc(sub)}</small></div>
        <div class="nb-tr"><i class="${x.cur === 'USD' ? 'u' : 'n'}${hz}" style="width:${Math.max(0.8, (x.rate / maxR) * 100).toFixed(1)}%" title="${esc(`${nm} ${pc(x.rate)} · ${yearTip(x)}`)}"></i></div>
        <div class="v">${pc(x.rate)}<span class="nb-unz">${yearTip(x)}</span></div></div>`;
    }).join('');
    box.innerHTML = `<div class="nb-hd"><div><h2>📈 은행 이자 vs IBKR 예치금 이자 <span class="hint">같은 돈을 1년 둘 때</span></h2><p class="nb-lead">${lead}</p></div></div>
      <div class="rt-ctl">
        <div class="rt-amtw"><label class="rt-amt">맡길 돈 (원)<input id="ib-amt" type="text" inputmode="numeric" autocomplete="off" data-num value="${Math.round(st.amt).toLocaleString('en-US')}"><small class="nb-amt-ko">${esc(won(st.amt))} · 약 ${us0(usd)} · ${nz0(nzd)}</small></label>
        <div class="rt-chips" role="group" aria-label="금액 빠르게 고르기">${CHIPS.map(([v, l]) => `<button type="button" data-rta="${v}" aria-pressed="${v === st.amt}">${l}</button>`).join('')}</div></div>
        <label class="rt-amt">IBKR에 함께 둘 주식 등 (US$)<input id="ib-nav" type="text" inputmode="numeric" autocomplete="off" data-num value="${Math.round(st.nav).toLocaleString('en-US')}"><small class="nb-amt-ko">총자산(NAV) 기준 감액에 들어가요</small></label>
        ${taxField('ib-tax')}
      </div>
      <div class="nb-kpis">${kpi(ib, 'IBKR 달러 현금', `공시 ${pc(I.usd.rate)} · 실효`)}${kpi(utd.rate >= ucall.rate ? utd : ucall, 'NZ 은행 USD 최고', `${esc((utd.rate >= ucall.rate ? utd : ucall).who || '')} ${utd.rate >= ucall.rate ? '1년 정기' : '외화통장'}`)}${kpi(ntd, 'NZD 1년 정기 최고', esc(ntd.who || ''))}${kpi(inz, 'IBKR NZD 현금', '기준금리 −2.5%p')}</div>
      <h3 class="nb-uh">언제든 꺼내는 돈(파킹)끼리: 얼마부터 IBKR이 나을까 <small>정기예금 빼고 · 원화 금액(로그 눈금) · 오른쪽 숫자 = IBKR이 나아지는 금액</small></h3>
      <div class="nb-ukey rt-key pk-key"><span class="nb-key"><i class="ib"></i>IBKR이 더 많음</span><span class="nb-key"><i class="bk"></i>은행이 더 많음</span><span class="nb-key"><i class="tick"></i>지금 금액 ${esc(won(st.amt))}</span></div>
      ${parkHtml(pk, mk)}
      <p class="hint">IBKR 금리는 공식 페이지를 검색 결과로 확인한 값(${esc(I.usd.asof)})이고, NZ 은행 USD→NZD 환전 비용은 추정이에요. 이자는 세후로 비교했어요(${esc(taxTxt())} — 위 '🧾 이자 세율'). 한국에서 보내는 비용은 빼고 달러가 이미 그곳에 있다고 본 비교예요. 보내는 비용까지는 '송금' 묶음의 송금 경로 시나리오에서 보세요. 'IBKR에 함께 둘 주식'을 넣으면 IBKR 쪽 금액 기준이 내려가요.</p>
      <h3 class="nb-uh">${esc(won(st.amt))}을 1년 둘 때 <small>실효 연이율(세전) · 세후 이자(${esc(taxTxt())}) · 세후 많은 순</small></h3>
      <div class="nb-ukey rt-key"><span class="nb-key"><i class="n"></i>NZD로 보관</span><span class="nb-key"><i class="u"></i>USD로 보관(환율 위험)</span><span class="nb-key"><i class="u rt-hz"></i>빗금 = 공식 페이지를 직접 확인 못 한 값</span></div>
      <div class="nb-grp">${bars}</div>
      <h3 class="nb-uh">잔액별 ${T.ibkr !== T.bank ? '세후 ' : ''}실효 이자율 <small>IBKR은 잔액이 클수록 공시 금리에 가까워져요${T.ibkr !== T.bank ? ` · ${esc(taxTxt())}를 뺀 값` : ''}</small></h3>
      <div class="nb-ukey">${Object.keys(OPT).map((id) => `<span class="nb-key"><i class="ln ${id.includes('usd') ? 'u' : 'n'}${DASH[id] === '2 4' ? ' dt' : DASH[id] ? ' ds' : ''}"></i>${esc(OPT[id][0])}</span>`).join('')}</div>
      <div class="nb-fig rt-cv" id="ib-curve"></div>
      <details class="vt"><summary>상품별 조건 표 (예금자 보호·세금·출금)</summary>${ibTable(X, mk)}</details>`;
    ibCurve(mk);
    parkWire(box, pk, mk);
    const a = $('#ib-amt', box), n = $('#ib-nav', box);
    a.addEventListener('change', () => { const v = parse(a.value); if (v >= 100000) { st.amt = Math.min(v, 5e10); save(); renderAll(); $('#ib-amt')?.focus(); } });
    n.addEventListener('change', () => { st.nav = Math.max(0, Math.min(parse(n.value), 1e8)); save(); renderAll(); $('#ib-nav')?.focus(); });
    box.querySelectorAll('[data-rta]').forEach((b) => b.addEventListener('click', () => { st.amt = +b.dataset.rta; save(); renderAll(); }));
    if (!root.FXTax) $('#ib-tax', box).addEventListener('change', (e) => { st.tax = +e.target.value; save(); renderAll(); $('#ib-tax')?.focus(); });
  }

  // 파킹끼리 금액 구간 띠: 원화 로그 눈금, IBKR 이 나은 구간만 색, 지금 금액 눈금, 마우스·손가락 위치의 금리 비교 툴팁
  const r3 = (v) => { if (!(v > 0)) return v; const e = Math.floor(Math.log10(v)) - 2; return Math.round(v / 10 ** e) * 10 ** e; };
  const PKN = {
    usd: ['IBKR 달러 vs NZ 은행 달러 (이자만)', () => 'NZ 은행 USD 외화통장 중 그 금액에서 가장 높은 곳', '달러끼리'],
    usd_fx: ['IBKR 달러 vs NZ 은행 달러 (1년 뒤 NZD로 바꿀 때까지)', () => `세후 이자 + 환전 비용(NZ 은행 약 ${pc(R.nz.conv, 1)} 추정 · IBKR 약 0.02%)`, '달러 1년+환전'],
    nzd: ['IBKR 달러 vs NZD 수시입출금', (pk) => (pk.call ? `${pk.call.who} ${pc(pk.call.rate)} · 조건 없음 · 환율 위험` : '—'), 'vs NZD 수시'],
    park: ['IBKR 달러 vs NZD 파킹 최고', (pk) => (pk.park ? `${pk.park.who} ${pk.park.type}${pk.park.notice ? ` ${pk.park.notice}일` : ''} ${pc(pk.park.rate)} · 보너스·노티스 포함 · 환율 위험` : '—'), 'vs NZD 파킹'],
    ib_nzd: ['IBKR NZD vs NZD 수시입출금', (pk) => `IBKR NZD 공시 ${pc(R.ibkr.nzd.rate, 3)} · 첫 NZ$1.5만 무이자${pk.call ? ` vs ${pk.call.who} ${pc(pk.call.rate)}` : ''}`, 'IBKR NZD'],
  };
  function parkHtml(pk, mk) {
    const X = (v) => (Math.log(v / pk.lo) / Math.log(pk.hi / pk.lo)) * 100, cur = X(Math.min(pk.hi, Math.max(pk.lo, st.amt)));
    const vtxt = (r) => {
      if (r.never) return [`${won(pk.hi)}까지 늘 은행`, 'IBKR이 나은 금액 없음'];
      if (r.always) return ['늘 IBKR', `${won(pk.lo)}~${won(pk.hi)} 전부`];
      if (r.segs.length === 1 && r.segs[0][1] >= pk.hi) return [`${won(r3(r.segs[0][0]))}부터`, us0(r3(r.segs[0][0] / mk.ru))];
      return [r.segs.map(([a, b]) => `${won(r3(a))}~${b >= pk.hi ? '' : won(r3(b))}`).join(', '), 'IBKR이 나은 구간'];
    };
    const rows = pk.rows.map((r) => {
      const [t, sub] = PKN[r.id], [v1, v2] = vtxt(r);
      return `<div class="pk-r" data-k="${r.id}"><div class="pk-n"><b>${esc(t)}</b><small>${esc(sub(pk))}</small></div><div class="pk-v"><b>${esc(v1)}</b><small>${esc(v2)}</small></div>
        <div class="pk-s">${r.segs.map(([a, b]) => `<i style="left:${X(a).toFixed(2)}%;width:${Math.max(0.4, X(b) - X(a)).toFixed(2)}%"></i>`).join('')}<u style="left:${cur.toFixed(2)}%"></u></div></div>`;
    }).join('');
    const ax = [[1e6, '100만'], [1e7, '1천만'], [1e8, '1억'], [1e9, '10억']].map(([v, l], i, a) => `<span style="left:${X(v).toFixed(2)}%" class="${i === 0 ? 's' : i === a.length - 1 ? 'e' : ''}">${l}</span>`).join('');
    return `<div class="pk nb-fig" role="list" aria-label="파킹끼리 IBKR이 나은 금액 구간">${rows}<div class="pk-ax" aria-hidden="true">${ax}</div><div class="pk-hl" hidden></div><div class="nb-tip pk-tip" hidden></div></div>`;
  }
  function parkWire(box, pk, mk) {
    const el = $('.pk', box); if (!el) return;
    const hl = $('.pk-hl', el), tip = $('.pk-tip', el);
    const move = (e) => {
      const s = $('.pk-s', el).getBoundingClientRect(), p = el.getBoundingClientRect(), f = (e.clientX - s.left) / s.width;
      if (f < 0 || f > 1) { hl.hidden = true; tip.hidden = true; return; }
      const v = r3(pk.lo * (pk.hi / pk.lo) ** f);
      hl.style.left = `${(e.clientX - p.left).toFixed(1)}px`; hl.hidden = false;
      tip.innerHTML = `<b>${esc(won(v))} (≈ ${us0(v / mk.ru)}) · 세후</b>${pk.rows.map((r) => { const a = r.at(v), w = a.ib - a.bank > 1e-9; return `<div><span>${esc(PKN[r.id][2])}</span><span>${a.unit === '%' ? `${pc(a.ib)} vs ${pc(a.bank)}` : `${sg(a.ib - a.bank)}`} → ${w ? 'IBKR' : '은행'}</span></div>`; }).join('')}`;
      tip.hidden = false;
      const x = e.clientX - p.left, y = e.clientY - p.top;
      tip.style.left = `${Math.max(0, Math.min(x > p.width / 2 ? x - 252 : x + 12, p.width - 250))}px`;   // 오른쪽 절반이면 왼쪽에(오른쪽 숫자를 가리지 않게) tip.style.top = `${Math.max(0, Math.min(y + 14, p.height - 150))}px`;
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerdown', move);
    el.addEventListener('pointerleave', () => { hl.hidden = true; tip.hidden = true; });
  }

  function ibTable(X, mk) {
    const I = R.ibkr, info = {
      nzd_td: ['최소 가입액 은행마다(NZ$1천~1만), 만기까지 묶임', '예금자보호 NZ$10만(은행당)', 'RWT 원천징수', '만기(중도 해지 시 불이익)'],
      nzd_call: ['출금 조건 은행마다 다름(지정 계좌 등)', '예금자보호 NZ$10만(은행당)', 'RWT 원천징수', '언제든'],
      usd_td: ['최소 US$1만', '보호 안 됨(외화 예금)', 'RWT 원천징수 · 환차익 과세 가능', '만기'],
      usd_call: ['은행마다 최소 잔액·월 수수료', '보호 안 됨(외화 예금)', 'RWT 원천징수 · 환차익 과세 가능', '언제든(송금 수수료 별도)'],
      ib_usd: [`첫 US$${I.usd.first.toLocaleString('en-US')} 0% · 총자산 US$10만 미만 감액`, '은행 예금 아님(DCS 대상 아님)', 'NZ에서 미리 떼지 않음 → 연말 IR3 신고(과도기 거주자 4년 면세) · 환차익 과세 가능', `언제든 · 출금 월 ${I.wd.free}회 무료`],
      ib_nzd: [`첫 NZ$${I.nzd.first.toLocaleString('en-NZ')} 0% · 총자산 감액`, '은행 예금 아님(DCS 대상 아님)', 'NZ에서 미리 떼지 않음 → 연말 IR3 신고(과도기 거주자 4년 면세)', `언제든 · 이후 출금 NZ$${I.wd.nzd}`],
    };
    const stOf = (x) => (x.id.startsWith('ib_') ? I[x.id === 'ib_usd' ? 'usd' : 'nzd'].st : x.id.startsWith('usd') ? x.st || 'ok' : 'ok');
    return `<div class="tbl"><table class="rt-tbl"><thead><tr><th>상품</th><th class="r">실효 연이율</th><th>조건</th><th>보호</th><th>세금</th><th>출금</th><th>확인</th></tr></thead><tbody>
      ${X.map((x) => `<tr><td><b>${esc(OPT[x.id][0])}</b>${x.who ? `<br><small>${esc(x.who)}</small>` : ''}</td><td class="r num">${pc(x.rate, x.rate < 0.5 ? 3 : 2)}</td>${info[x.id].map((t) => `<td><small>${esc(t)}</small></td>`).join('')}<td>${stTag(stOf(x))}</td></tr>`).join('')}
    </tbody></table></div>
    <ul class="pnotes"><li>${esc(I.usd.note)}</li><li>${esc(I.nzd.note)}</li><li>NZ 은행 금리는 은행 탭 위 표와 같은 자료(${esc(N.checked)} 확인)예요. USD 외화예금은 위 'USD 외화예금' 섹션 참고.</li><li>USD로 둔 돈을 결국 NZD로 쓰면 환전 비용(IBKR 약 0.02%, NZ 은행 약 ${pc(R.nz.conv, 1)})과 환율 변화가 이자 차이보다 클 수 있어요. 위 '송금 경로 시나리오'에서 함께 계산해 보세요.</li></ul>`;
  }

  // 잔액별 실효 이자율 곡선 (원화 축, 선형)
  function ibCurve(mk) {
    const box = $('#ib-curve'); if (!box) return;
    const W = fitW(box, 960), Hh = 240, m = { l: 40, r: 104, t: 12, b: 30 }, pw = W - m.l - m.r, ph = Hh - m.t - m.b;
    const xmax = Math.max(5e8, Math.ceil((st.amt * 1.2) / 1e8) * 1e8), n = 120, xs = [];
    for (let i = 1; i <= n; i++) xs.push((xmax * i) / n);
    const o = { N, I: R.ibkr, nav: st.nav, ...tOpt() }, aft = o.taxIb !== o.tax, rv = (x) => (aft ? x.after : x.rate);
    const Ys = xs.map((v) => rateOptions(v, mk, o));
    const ids = Object.keys(OPT), val = (i, id) => rv(Ys[i].find((x) => x.id === id));
    const ymax = Math.ceil(Math.max(...ids.map((id) => Math.max(...xs.map((_, i) => val(i, id))))) + 0.5);
    const X = (v) => m.l + (v / xmax) * pw, Y = (p) => m.t + ph - (Math.max(0, p) / ymax) * ph;
    const path = (id) => xs.map((v, i) => `${i ? 'L' : 'M'}${X(v).toFixed(1)},${Y(val(i, id)).toFixed(1)}`).join('');
    const yt = []; for (let p = 0; p <= ymax; p += 1) yt.push(p);
    const xt = []; const step = xmax <= 5e8 ? 1e8 : xmax <= 1e9 ? 2e8 : 5e8; for (let v = 0; v <= xmax; v += step) xt.push(v);
    // 오른쪽 끝 이름표: 겹치지 않게 아래로 밀기
    const ends = ids.map((id) => ({ id, y: Y(val(n - 1, id)), v: val(n - 1, id) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;
    const col = (id) => `var(--c-${id.includes('usd') ? 'usd' : 'nzd'})`;
    const cur = Math.min(xmax, st.amt), ci = rateOptions(cur, mk, o), u10 = 10000 * mk.ru, u100 = Math.max(0, 100000 - st.nav) * mk.ru;
    box.innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" width="100%" role="img" aria-label="잔액별 실효 이자율">
      ${yt.map((p) => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(p)}" y2="${Y(p)}" stroke="var(--line)"/><text class="ax" x="${m.l - 6}" y="${Y(p) + 4}" text-anchor="end">${p}%</text>`).join('')}
      ${xt.map((v) => `<text class="ax" x="${X(v)}" y="${Hh - 10}" text-anchor="${v === 0 ? 'start' : 'middle'}">${v === 0 ? '0' : `${v / 1e8}억`}</text>`).join('')}
      ${[[u10, 'US$1만'], [u100, 'US$10만']].filter(([v]) => v > 0 && v < xmax).map(([v, l]) => `<line x1="${X(v)}" x2="${X(v)}" y1="${m.t}" y2="${m.t + ph}" stroke="var(--line)" stroke-dasharray="2 3"/><text class="ax" x="${X(v) + 3}" y="${m.t + 10}">${l}</text>`).join('')}
      <line x1="${X(cur)}" x2="${X(cur)}" y1="${m.t}" y2="${m.t + ph}" stroke="var(--muted)" stroke-dasharray="3 3"/>
      ${ids.map((id) => `<path d="${path(id)}" fill="none" stroke="${col(id)}" stroke-width="${id === 'ib_usd' ? 3 : 2}"${DASH[id] ? ` stroke-dasharray="${DASH[id]}"` : ''} stroke-linejoin="round"/>`).join('')}
      ${ends.map((e) => `<text class="lb${e.id === 'ib_usd' ? ' on' : ''}" x="${W - m.r + 6}" y="${e.y + 4}" style="font-size:11.5px">${esc(OPT[e.id][0].replace('1년 정기예금', '1년 정기').replace(' 현금', ''))} ${e.v.toFixed(e.v < 0.5 ? 2 : 2)}%</text>`).join('')}
      <circle cx="${X(cur)}" cy="${Y(rv(ci.find((x) => x.id === 'ib_usd')))}" r="5" fill="var(--c-usd)" stroke="var(--surface)" stroke-width="2"/>
      <line class="hl" x1="0" x2="0" y1="${m.t}" y2="${m.t + ph}" stroke="var(--ink)" style="display:none"/>
      <rect x="${m.l}" y="${m.t}" width="${pw}" height="${ph}" fill="transparent"/>
    </svg><div class="nb-tip" hidden></div>`;
    const svg = box.querySelector('svg'), tip = box.querySelector('.nb-tip'), hl = svg.querySelector('.hl');
    const move = (e) => {
      const pt = svg.getBoundingClientRect(), sx = ((e.clientX - pt.left) / pt.width) * W;
      if (sx < m.l || sx > W - m.r) { hl.style.display = 'none'; tip.hidden = true; return; }
      const v = Math.max(1e6, Math.round((((sx - m.l) / pw) * xmax) / 1e6) * 1e6), q = rateOptions(v, mk, o);
      hl.setAttribute('x1', sx); hl.setAttribute('x2', sx); hl.style.display = '';
      tip.innerHTML = `<b>${esc(won(v))} (≈ ${us0(v / mk.ru)})${aft ? ' · 세후' : ''}</b>${q.map((x) => `<div><span>${esc(OPT[x.id][0])}</span><span>${pc(rv(x))}</span></div>`).join('')}`;
      tip.hidden = false;
      const left = (sx / W) * pt.width; tip.style.top = '8px'; tip.style.left = `${Math.min(Math.max(left + 12, 0), pt.width - 230)}px`;
    };
    svg.addEventListener('pointermove', move); svg.addEventListener('pointerleave', () => { hl.style.display = 'none'; tip.hidden = true; });
  }

  function cards() {
    if (!R || !K || !N || !N.td) return;
    const mk = mkt(), sends = ['#bk-c-send', '#sd-best'].map((s) => $(s)).filter(Boolean), ci = $('#bk-c-ib'); if (!mk) return;   // '송금' 탭에도 같은 한 줄
    if (sends.length) {
      const P = params(), res = scenarios(st.amt, mk, P, opt()), S = res.S.slice().sort((a, b) => b.final - a.final), rc = remitCosts(st.amt, mk, P);
      const cheap = Object.entries(rc).sort((a, b) => b[1].nzd - a[1].nzd)[0], cn = (CONDS.find((c) => c[0] === cheap[0]) || [0, cheap[0]])[1];
      const line = `${esc(won(st.amt))}${st.H ? `을 ${esc(HS.find((h) => h[0] === st.H)[1])} 둘 때` : '을 바로 쓸 때'} 가장 많이 남는 길 <b>${esc(nameOf(S[0], st.H)[0])}</b>(${sg(S[0].net)}) · 송금 비용만 가장 싼 길 <b>${esc(cn)}</b>(${pc(cheap[1].pct)})`;
      sends.forEach((el) => { el.innerHTML = line; });
    }
    if (ci) {
      const I = R.ibkr, pk = parkCmp(mk, { N, I, nav: st.nav, ...tOpt(), conv: R.nz.conv, fx: I.fx }), r = pk.rows.find((x) => x.id === 'usd');
      const ib = rateOptions(st.amt, mk, { N, I, nav: st.nav, ...tOpt() }).find((x) => x.id === 'ib_usd');
      ci.innerHTML = `IBKR 달러 실효 <b>${pc(ib.rate)}</b>(${esc(won(st.amt))}) · 파킹끼리 NZ 은행 외화통장보다 IBKR이 나은 건 ${r.never ? `${esc(won(pk.hi))}까지 없음` : r.segs[0][0] <= pk.lo ? '모든 금액' : `<b>${esc(won(r3(r.segs[0][0])))}부터</b>`}`;
    }
  }
  function renderAll() {
    if (!R || !K || !N || !N.td) return;
    ibView(); rtView(); cards(); drawn = true;
  }
  root.addEventListener('fx:send', () => { const v = root.FXSend.get().krw; if (v === st.amt) return; st.amt = v; keep(); if (drawn) renderAll(); else cards(); });
  root.addEventListener('fx:tax', () => {
    if (!drawn) return;
    const a = document.activeElement, id = a && (a.id === 'rt-tax' || a.id === 'ib-tax') ? a.id : null;
    renderAll(); if (id) document.getElementById(id)?.focus();
  });
  // 은행 탭 묶음을 바꾸면: 숨어 있던 동안 그린 그래프 폭을 지금 화면에 맞춰 다시 그림
  root.addEventListener('bank:sub', (e) => { if (!drawn || document.body.dataset.view !== 'bank') return; const s = e.detail; if (s === 'usd' || s === 'all') ibView(); if (s === 'send' || s === 'all') rtView(); cards(); });
  function load() {
    if (loading || !$('#rt-panel')) return;
    loading = true;
    const get = (u) => fetch(u, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(u); return r.json(); });
    Promise.all([get('data/routes.json'), get('data/kr-banks.json'), get('data/nz-banks.json')]).then(([a, b, c]) => {
      R = a; K = b; N = c; FX = root.__FX || FX;
      if (document.body.dataset.view === 'bank') renderAll(); else cards();
    }).catch(() => { loading = false; const t = '<p class="hint">경로 비교 자료를 불러오지 못했어요.</p>'; ['#rt-panel', '#ib-panel', '#sd-best'].forEach((s) => { const el = $(s); if (el) el.innerHTML = t; }); });
  }
  root.addEventListener('fx:data', (e) => { FX = e.detail || root.__FX; if (drawn || document.body.dataset.view === 'bank') renderAll(); else cards(); });
  const obs = () => { const v = document.body.dataset.view; if (v !== 'bank' && v !== 'send') return; FX = root.__FX || FX; load(); if (v === 'bank' && !drawn) renderAll(); };
  new MutationObserver(obs).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', obs); else obs();
})(typeof window !== 'undefined' ? window : globalThis);
