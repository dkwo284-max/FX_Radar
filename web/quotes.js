// 뉴질랜드 → 한국 업체 견적: 금액 구간별 견적(fx.json quotes.tiers)으로 넣은 금액의 총비용을 어림한다.
// 업체마다 금액이 커지면 환율이 좋아지는 폭이 달라, 작은 금액 견적을 그대로 늘려 쓰면 틀린다(2026-12 웨스턴유니온 5.4% → 0.9%).
// 총비용 % = 수수료 + 환율 마진 = 1 − 받는 원화 ÷ (보낸 NZ달러 × 중간 환율). 테스트 tests/quotes_test.js
(function (root) {
  const cost = (t, p) => (1 - p.received / (t.amount * t.mid)) * 100;
  const tiersOf = (q) => ((q && q.tiers) || []).filter((t) => t.mid > 0 && t.providers.length).sort((a, b) => a.amount - b.amount);
  /** 금액 amt 의 업체별 총비용 %, 낮은 순. 구간 사이는 금액의 로그로 잇고, 맨 아래 구간보다 작으면 고정 수수료를 그대로 뺀다 */
  function at(q, amt) {
    const T = tiersOf(q); if (!T.length || !(amt > 0)) return [];
    let i = T.findIndex((t) => t.amount >= amt); if (i < 0) i = T.length - 1;
    const hi = T[i], lo = T[Math.max(0, i - 1)], k = hi === lo || amt >= hi.amount ? 1 : Math.log(amt / lo.amount) / Math.log(hi.amount / lo.amount);
    const out = [];
    for (const p of hi.providers) {
      const b = lo.providers.find((x) => x.name === p.name); let c;
      if (amt < T[0].amount) c = p.rate ? (1 - (Math.max(0, amt - (p.fee || 0)) * p.rate) / (amt * hi.mid)) * 100 : cost(hi, p);
      else if (k === 1) c = cost(hi, p);
      else if (b) c = cost(lo, b) + (cost(hi, p) - cost(lo, b)) * k;
      else continue;
      out.push({ name: p.name, cost: c });
    }
    return out.sort((a, b) => a.cost - b.cost);
  }
  /** 업체 × 금액 표: {amounts, rows:[{name, c:[%|null]}]} */
  function table(q) {
    const T = tiersOf(q), names = [...new Set(T.flatMap((t) => t.providers.map((p) => p.name)))];
    const rows = names.map((name) => ({ name, c: T.map((t) => { const p = t.providers.find((x) => x.name === name); return p ? cost(t, p) : null; }) }));
    return { amounts: T.map((t) => t.amount), rows: rows.sort((a, b) => (a.c[0] ?? 99) - (b.c[0] ?? 99)) };
  }
  const api = { at, table };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FXQuotes = api;
})(typeof window !== 'undefined' ? window : globalThis);
