// 🏦 은행 탭 — 뉴질랜드 은행 금리(정기예금·통장)와 오클랜드 지점·ATM 접근성. AI 없음.
// 데이터는 data/nz-banks.json 하나(은행 공식 페이지·비교 사이트 금리 + OpenStreetMap 위치). 공식 페이지에서 읽은 칸은 off 에 기록(scripts/official_rates.js). 화면 문구의 숫자는 모두 이 파일에서 계산합니다.
(function (root) {
  'use strict';
  const TERMS = [['m3', '3개월'], ['m6', '6개월'], ['m9', '9개월'], ['y1', '1년'], ['y2', '2년'], ['y3', '3년'], ['y5', '5년']];
  const TYPES = [['수시입출금', '조건 없이 언제든 출금'], ['보너스', '매달 조건을 지켜야 최고 금리'], ['노티스', '출금 전 32·90일 통지'], ['비은행', '은행이 아닌 회사의 상품']];
  /** 공식 페이지에서 확인한 값인지: 정기예금은 기간(key)별, 통장은 상품 전체 */
  const isOff = (row, key) => !!(row && row.off && (key == null || (row.off.terms || []).includes(key)));
  const mx = (a) => { const b = a.filter((v) => v != null); return b.length ? Math.max(...b) : null; };

  // ── 계산(테스트 가능) ──
  /** 은행별 오클랜드 지점·ATM 수 ('기타' 제외), 많은 순 */
  function access(loc) {
    const m = new Map();
    for (const [bank, kind] of loc) {
      if (bank === '기타') continue;
      const o = m.get(bank) || { bank, branches: 0, atms: 0, total: 0 };
      if (kind === 'B') o.branches++; else o.atms++;
      o.total++; m.set(bank, o);
    }
    return [...m.values()].sort((a, b) => b.total - a.total || b.branches - a.branches);
  }
  /** 은행마다 접근성 + 유형별 최고 금리 */
  function score(td, sv, acc) {
    const names = new Set([...td.map((r) => r.bank), ...sv.filter((r) => r.bank).map((r) => r.provider)]);
    return [...names].map((bank) => {
      const a = acc.find((r) => r.bank === bank) || { branches: 0, atms: 0, total: 0 };
      const t = td.find((r) => r.bank === bank) || {};
      const mine = sv.filter((r) => r.provider === bank && r.bank);
      const by = (type) => mx(mine.filter((r) => r.type === type).map((r) => r.rate));
      const call = by('수시입출금'), bonus = by('보너스'), notice = by('노티스');
      return { bank, branches: a.branches, atms: a.atms, total: a.total, call, bonus, notice, savings: mx([call, bonus, notice]), y1: t.y1 ?? null, y5: t.y5 ?? null };
    }).sort((x, y) => y.total - x.total);
  }
  /** 항목별 1위 (같으면 함께) */
  function best(td, sv, acc) {
    const top = (rows, get) => { const ok = rows.filter((r) => get(r) != null); if (!ok.length) return null; const m = Math.max(...ok.map(get)); return { value: m, who: ok.filter((r) => get(r) === m) }; };
    const out = {};
    for (const [k, col, label] of [['td6', 'm6', '6개월 정기예금'], ['td12', 'y1', '1년 정기예금'], ['td60', 'y5', '5년 정기예금']]) {
      const t = top(td, (r) => r[col]); if (t) out[k] = { value: t.value, who: t.who.map((r) => r.bank).join(', '), what: label, off: t.who.every((r) => isOff(r, col)) };
    }
    const banks = sv.filter((r) => r.bank);
    for (const [k, type] of [['call', '수시입출금'], ['bonus', '보너스'], ['notice', '노티스']]) {
      const t = top(banks.filter((r) => r.type === type), (r) => r.rate);
      if (t) out[k] = { value: t.value, who: t.who.map((r) => r.provider).join(', '), what: t.who.map((r) => r.product).join(', '), off: t.who.every((r) => isOff(r)) };
    }
    for (const [k, col] of [['access', 'total'], ['branches', 'branches'], ['atms', 'atms']]) {
      const t = top(acc, (r) => r[col]); if (t) out[k] = { value: t.value, who: t.who.map((r) => r.bank).join(', ') };
    }
    return out;
  }
  /** 1년 세후 이자: 정기예금 1년(최소 금액 이상) + 통장(금리 1년 고정 가정). PIE 는 세율 최대 28% */
  function afterTax(td, sv, amt, taxPct, piePct) {
    const tax = taxPct / 100, pir = piePct != null ? piePct / 100 : Math.min(tax, 0.28), items = [];
    td.forEach((r) => { if (r.y1 != null && !(r.min > amt)) items.push({ name: `${r.bank} 1년 정기예금`, bank: r.bank, kind: '정기예금', rate: r.y1, t: tax }); });
    sv.forEach((r) => { if (r.rate != null) items.push({ name: `${r.provider} ${r.product}`, bank: r.provider, kind: r.type, pie: r.pie, bonus: r.type === '보너스', rate: r.rate, t: r.pie ? pir : tax, wd: r.wd || null }); });
    items.forEach((d) => { d.net = (amt * d.rate / 100) * (1 - d.t); });
    return items.sort((a, b) => b.net - a.net);
  }
  /**
   * 추천 우선순위 — 항목별로 '금리 점수'(그 항목 안에서 최저 0 ~ 최고 1)와 '접근성 점수'(오클랜드 지점+ATM, 로그 눈금 0~1)를
   * 가중합해 100점으로. w = 사용자가 고른 접근성 중요도(0~1), 항목마다 배수를 곱함(생활비 통장은 접근성을 더, 정기예금은 덜).
   * 비은행(예금자보호 다름)은 뺌. 같은 은행 상품이 여럿이면 점수가 가장 높은 하나만.
   */
  const RK_MULT = { daily: 1.5, park: 0.6, td: 0.35 };
  function recommend(td, sv, acc, o = {}) {
    const w = o.w ?? 0.4, term = o.term || 'y1';
    const amax = Math.max(1, ...acc.map((a) => a.total));
    const A = (bank) => { const a = acc.find((r) => r.bank === bank) || { branches: 0, atms: 0, total: 0 }; return { branches: a.branches, atms: a.atms, total: a.total, s: Math.log1p(a.total) / Math.log1p(amax) }; };
    const rank = (items, wa) => {
      const rs = items.map((d) => d.rate), lo = Math.min(...rs), hi = Math.max(...rs);
      const out = items.map((d) => {
        const a = A(d.bank), r = hi === lo ? 1 : (d.rate - lo) / (hi - lo);
        return { ...d, acc: a, wa, pr: (1 - wa) * r * 100, pa: wa * a.s * 100, score: Math.round(((1 - wa) * r + wa * a.s) * 100) };
      }).sort((x, y) => y.pr + y.pa - (x.pr + x.pa) || y.rate - x.rate || y.acc.total - x.acc.total);
      const seen = new Set(); return out.filter((d) => (seen.has(d.bank) ? false : seen.add(d.bank)));
    };
    const banks = sv.filter((r) => r.bank && r.rate != null);
    const svItem = (r) => ({ bank: r.provider, product: r.product, type: r.type, rate: r.rate, base: r.base ?? null, cond: r.cond, pie: !!r.pie, off: isOff(r), wd: r.wd || null });
    // 무료 출금이 월 몇 회로 제한된 통장(초과 시 수수료)은 매일 쓰는 생활비 통장에서 뺌
    const limited = (d) => !!(d.wd && d.wd.k === 'fee');
    const cl = (v) => Math.max(0, Math.min(0.95, v));
    return {
      daily: rank(banks.filter((r) => r.type === '수시입출금').map(svItem).filter((d) => !limited(d)), cl(w * RK_MULT.daily)),
      dailyOut: banks.filter((r) => r.type === '수시입출금').map(svItem).filter(limited),
      park: rank(banks.map(svItem), cl(w * RK_MULT.park)),
      td: rank(td.filter((r) => r[term] != null).map((r) => ({ bank: r.bank, product: `${(TERMS.find(([k]) => k === term) || [, term])[1]} 정기예금`, rate: r[term], min: r.min, off: isOff(r, term) })), cl(w * RK_MULT.td)),
      access: acc.filter((a) => a.total > 0).map((a) => ({ bank: a.bank, acc: A(a.bank), score: Math.round(A(a.bank).s * 100) })),
    };
  }
  // ── USD 외화예금 (data/nz-banks.json 의 usd) ──
  const UTERMS = [['d30', '30일'], ['d60', '60일'], ['d90', '90일'], ['d180', '180일'], ['d365', '1년']];
  /** USD 를 1년 맡길 때 세후 이자(수수료 뺌). 통장은 금리가 1년 내내 같다고 가정, 정기예금은 1년 만기.
   *  통장 최소 잔액 미만이면 이자 0(월 수수료는 그대로), 정기예금 최소 미만이면 가입 못 함(can:false). */
  function usdYear(rows, amt, taxPct) {
    const t = taxPct / 100, out = [];
    for (const r of rows || []) {
      if (r.call != null) {
        const below = r.min != null && amt < r.min, gross = below ? 0 : (amt * r.call) / 100;
        const fee = r.fee ? (r.waive != null && amt > r.waive ? 0 : r.fee * 12) : 0;
        out.push({ bank: r.bank, kind: 'call', rate: r.call, st: r.st, min: r.min, minT: !!r.minT, below, can: true, gross, tax: gross * t, fee, waived: !!r.fee && !fee, net: gross * (1 - t) - fee });
      }
      if (r.td && r.td.d365 != null) {
        const can = !(r.tdMin != null && amt < r.tdMin), gross = can ? (amt * r.td.d365) / 100 : 0;
        out.push({ bank: r.bank, kind: 'td', rate: r.td.d365, st: r.st, min: r.tdMin, below: !can, can, gross, tax: gross * t, fee: 0, net: gross * (1 - t) });
      }
    }
    return out.sort((a, b) => b.can - a.can || b.net - a.net);
  }
  /** USD 를 1년 들고 있었을 때 환율만의 손익(NZD 기준 %). usd[i] = 1 NZD 당 USD. 구간 끝날마다 365일 전(그날 또는 직전 고시일)과 비교 */
  function fxHold(d, usd, days = 365) {
    const T = (d || []).map((s) => Date.parse(s)), out = [];
    let s = 0;
    for (let i = 0; i < T.length; i++) {
      const lim = T[i] - days * 864e5; if (!(T[0] <= lim)) continue;
      while (s + 1 < i && T[s + 1] <= lim) s++;
      if (usd[s] > 0 && usd[i] > 0) out.push({ from: d[s], to: d[i], r: (usd[s] / usd[i] - 1) * 100 });
    }
    if (!out.length) return null;
    const v = out.map((x) => x.r);
    return { n: out.length, last: out[out.length - 1], lo: Math.min(...v), hi: Math.max(...v), first: out[0] };
  }
  const api = { access, score, best, afterTax, isOff, recommend, TERMS, UTERMS, usdYear, fxHold };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.FXNzBanks = api;

  // ── 화면 ──
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pct = (v) => (v == null ? '–' : `${Number(v).toFixed(2)}%`);
  const nz0 = (v) => `NZ$${Math.round(v).toLocaleString('en-NZ')}`;
  const srcA = (ids) => (ids || []).filter((i) => N.sources[i]).map((i) => `<a href="${esc(N.sources[i].u)}" target="_blank" rel="noopener">[${i + 1}]</a>`).join(' ');
  let N = null, ACC = [], SC = [], BEST = {}, tradeKey = 'savings', curveBank = null, amt = 50000, tax = 33, drawn = false, rkMode = 'bal', rkTerm = 'y1';
  const TAXES = [[10.5, '10.5% (연 $15,600 이하)'], [17.5, '17.5% (~$53,500)'], [30, '30% (~$78,100)'], [33, '33% (~$180,000)'], [39, '39% ($180,000 초과)']];
  // 세율은 은행 탭 '🧾 이자 세율'(taxrate.js)이 내 정보로 계산. 없으면 예전 선택 칸
  const TX = () => (root.FXTax ? root.FXTax.get() : { bank: tax, pie: Math.min(tax, 28), ibkr: tax });
  const taxField = (id) => (root.FXTax ? root.FXTax.field(id) : `<label for="${id}">내 세율 (연소득 기준)<select id="${id}">${TAXES.map(([v, l]) => `<option value="${v}"${v === tax ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`);
  const RK_MODES = [['rate', '금리 우선', 0.15], ['bal', '균형', 0.4], ['near', '가까운 은행 우선', 0.7]];
  const fitW = (box, max) => Math.max(330, Math.min(max, (box.clientWidth || max) - 32));
  const OFF = '<span class="nb-off" title="은행 공식 페이지에서 확인">✓ 공식</span>', CMP = '<span class="nb-cmp" title="비교 사이트 값">비교 사이트</span>';
  const tag = (o) => (o == null ? '' : o ? OFF : CMP);
  // 출금 조건 표시: ⚠️ 무료 출금 횟수 제한(초과 수수료) · 🎯 출금 횟수가 보너스 조건 · ⏳ 통지 후 출금 · 🔓 제한 없음 · ❔ 확인 필요
  const WD_IC = { fee: '⚠️', bonus: '🎯', notice: '⏳', free: '🔓', chk: '❔' };
  const wdTag = (w, long) => (w ? `<span class="nb-wd ${w.k}" title="${esc(w.d || w.t)}">${WD_IC[w.k] || ''} ${esc(w.t)}${long && w.d ? `<small>${esc(w.d)}</small>` : ''}</span>` : '');
  const WD_KEY = '<span class="nb-wdkey">출금: ⚠️ 무료 횟수 제한(넘으면 수수료) · 🎯 출금하면 보너스에 영향 · ⏳ 미리 통지 · 🔓 횟수 제한 없음</span>';
  const MET = { savings: '통장 최고(조건 포함)', call: '수시입출금', notice: '노티스', y1: '정기예금 1년', y5: '정기예금 5년' };

  const offBanks = () => (N.official || []).filter((o) => o.st === 'ok').map((o) => o.bank.replace(' Bank', '')).join('·');
  function hero() {
    const B = BEST, t = (k) => B[k] || { value: null, who: '—', what: '' };
    const age = Math.round((Date.parse(new Date().toLocaleDateString('sv-SE', { timeZone: 'Pacific/Auckland' })) - Date.parse(N.checked)) / 864e5);
    const tile = (k, label, v, sub, acc) => `<div class="nb-k${acc ? ' acc' : ''}"><span>${label}</span><b>${v}</b><small>${esc(sub)}${acc ? '' : ` ${tag(t(k).off)}`}</small></div>`;
    const lowAcc = SC.filter((r) => r.total <= 3 && r.savings != null).sort((a, b) => b.savings - a.savings).slice(0, 2).map((r) => r.bank);
    $('#nb-hero').innerHTML = `<div class="nb-top"><h2>🇳🇿 뉴질랜드 은행 금리 · 오클랜드 접근성</h2>
        <nav class="nb-jump" aria-label="은행 탭 바로가기"><a href="#nb-rank">추천 순위</a><a href="#nb-trade">금리 vs 거리</a><a href="#nb-maps">지도</a><a href="#nb-curve">정기예금</a><a href="#nb-calc">세후 이자</a><a href="#nb-usd">💵 USD 예금</a><a href="#ib-panel">📈 IBKR 이자</a><a href="#kb-panel">🇰🇷 한국 은행</a><a href="#rt-panel">🧭 송금 경로</a></nav></div>
      <p class="nb-lead">가장 높은 금리는 <b>${esc(t('td60').who)} 5년 정기예금 ${pct(t('td60').value)}</b>, 바로 꺼낼 수 있는 은행 통장은 <b>${esc(t('call').who)} ${esc(t('call').what)} ${pct(t('call').value)}</b>예요.
        오클랜드에서 지점·ATM이 가장 많은 은행은 <b>${esc(t('access').who)}(${t('access').value}곳)</b>${lowAcc.length ? `인데, 금리가 높은 ${esc(lowAcc.join('·'))}는 오클랜드 지점이 거의 없어요` : ''}.</p>
      <div class="nb-kpis">
        ${tile('call', '수시입출금 통장 (조건 없음)', pct(t('call').value), `${t('call').who} ${t('call').what}`)}
        ${tile('bonus', '보너스 통장 (매달 조건)', pct(t('bonus').value), `${t('bonus').who} ${t('bonus').what}`)}
        ${tile('notice', '노티스 통장 (출금 전 통지)', pct(t('notice').value), `${t('notice').who} ${t('notice').what}`)}
        ${tile('td6', '정기예금 6개월', pct(t('td6').value), t('td6').who)}
        ${tile('td12', '정기예금 1년', pct(t('td12').value), t('td12').who)}
        ${tile('td60', '정기예금 5년', pct(t('td60').value), t('td60').who)}
        ${tile('branches', '오클랜드 지점 최다', `${t('branches').value}곳`, t('branches').who, 1)}
        ${tile('atms', '오클랜드 ATM 최다', `${t('atms').value}곳`, t('atms').who, 1)}
      </div>
      <p class="hint">금리: 연 이율·세전. ${OFF} = ${esc(offBanks())} 공식 페이지에서 ${esc(N.official_checked || N.checked)} 확인, 나머지는 비교 사이트(${esc(N.checked)})${age > 10 ? ` <b class="down">(⚠️ ${age}일 전)</b>` : ''} · 매주 자동 재확인 · 지점·ATM: OpenStreetMap ${esc(N.loc_asof)} (실제보다 적게 잡힘) · 가입 전 은행 사이트에서 다시 확인하세요</p>`;
  }

  // ── 추천 우선순위 (항목별 카드 4개) ──
  function rankView() {
    const box = $('#nb-rank'); if (!box) return;
    const w = (RK_MODES.find((m) => m[0] === rkMode) || RK_MODES[1])[2];
    const RK = recommend(N.td, N.sv, ACC, { w, term: rkTerm });
    const p100 = (v) => Math.round(v * 100);
    const accTxt = (a) => (a.total ? `지점 ${a.branches} · ATM ${a.atms}` : '오클랜드 지점·ATM 없음');
    const medal = ['🥇', '🥈', '🥉'];
    const bar = (d) => `<div class="bar" title="금리 점수 ${Math.round(d.pr)} + 접근성 점수 ${Math.round(d.pa)} = ${d.score}점"><div class="nb-tr st">${d.pr >= 0.5 ? `<i style="width:${d.pr.toFixed(1)}%;background:var(--accent)"></i>` : ''}${d.pa >= 0.5 ? `<i class="nb-hatch" style="width:${d.pa.toFixed(1)}%"></i>` : ''}</div><em>${d.score}점</em></div>`;
    const item = (d, i, kind) => {
      const flags = [];
      if (kind !== 'access') flags.push(tag(d.off));
      if (d.wd) flags.push(wdTag(d.wd));
      if (d.type === '보너스') flags.push(`<span>조건 못 지키면 ${pct(d.base)}</span>`);
      if (d.type === '노티스' && !d.wd) flags.push(`<span>출금 ${/90/.test(d.product) ? 90 : 32}일 전 통지</span>`);
      if (d.pie) flags.push('<span class="nb-tag">PIE</span>');
      if (d.min) flags.push(`<span>최소 ${nz0(d.min)}</span>`);
      flags.push(`<span>${accTxt(d.acc)}</span>`);
      const v = kind === 'access' ? `${d.acc.total}곳` : pct(d.rate);
      const sub = kind === 'access' ? '' : `<small>${esc(String(d.product).replace(/ \(PIE[^)]*\)/, ''))}</small>`;
      const b = kind === 'access'
        ? `<div class="bar" title="지점 ${d.acc.branches} · ATM ${d.acc.atms}"><div class="nb-tr st">${d.acc.branches ? `<i style="width:${(d.acc.branches / RK.access[0].acc.total * 100).toFixed(1)}%;background:var(--accent)"></i>` : ''}${d.acc.atms ? `<i style="width:${(d.acc.atms / RK.access[0].acc.total * 100).toFixed(1)}%;background:color-mix(in srgb,var(--accent) 38%,transparent)"></i>` : ''}</div><em>${d.score}점</em></div>`
        : bar(d);
      return `<li class="nb-ri${i < 3 ? ' top' : ''}"><span class="k">${medal[i] || i + 1}</span><span class="n"><b>${esc(d.bank)}</b>${sub}</span><span class="v">${v}</span>${b}<span class="meta">${kind === 'access' ? '' : flags.join('')}</span></li>`;
    };
    const list = (rows, kind, n = 5) => `<ol>${rows.slice(0, n).map((d, i) => item(d, i, kind)).join('')}</ol>${rows.length > n ? `<details><summary>나머지 ${rows.length - n}곳 보기</summary><ol start="${n + 1}">${rows.slice(n).map((d, i) => item(d, i + n, kind)).join('')}</ol></details>` : ''}`;
    const wtxt = (rows) => (rows[0] ? `금리 ${100 - p100(rows[0].wa)}% + 접근성 ${p100(rows[0].wa)}%` : '');
    const top = (rows, f) => (rows[0] ? f(rows[0]) : '—');
    const termSeg = `<div class="seg" role="group" aria-label="정기예금 기간">${[['m6', '6개월'], ['y1', '1년'], ['y2', '2년'], ['y5', '5년']].map(([k, l]) => `<button type="button" data-nbq="${k}" aria-pressed="${k === rkTerm}">${l}</button>`).join('')}</div>`;
    const tl = (TERMS.find(([k]) => k === rkTerm) || [, ''])[1];
    box.innerHTML = `<div class="nb-hd"><div><h2>목적별 추천 순위</h2><p class="hint">금리와 오클랜드 지점·ATM 접근성을 함께 따져 매긴 순위예요. 위쪽 버튼으로 무엇을 더 중요하게 볼지 고르면 순위가 바로 바뀌어요.</p></div>
        <div class="seg" role="group" aria-label="무엇을 더 중요하게 볼까">${RK_MODES.map(([k, l]) => `<button type="button" data-nbr="${k}" aria-pressed="${k === rkMode}">${l}</button>`).join('')}</div></div>
      <ul class="nb-rk-top" aria-label="추천 조합">
        <li>💳 생활비 통장<b>${top(RK.daily, (d) => esc(d.bank))}</b><small>${top(RK.daily, (d) => `${pct(d.rate)} · ${d.acc.total}곳`)}</small></li>
        <li>🅿️ 잠시 맡길 돈 (파킹)<b>${top(RK.park, (d) => esc(d.bank))}</b><small>${top(RK.park, (d) => `${pct(d.rate)} · ${esc(d.type)}`)}</small></li>
        <li>🔒 ${tl} 묶어둘 돈<b>${top(RK.td, (d) => esc(d.bank))}</b><small>${top(RK.td, (d) => pct(d.rate))}</small></li>
        <li>🏧 현금·창구 업무<b>${top(RK.access, (d) => esc(d.bank))}</b><small>${top(RK.access, (d) => `지점 ${d.acc.branches} · ATM ${d.acc.atms}`)}</small></li>
      </ul>
      <p class="hint"><span class="nb-key"><i style="background:var(--accent)"></i>금리 점수</span><span class="nb-key"><i class="nb-hatch"></i>접근성 점수</span>막대 길이 = 100점 만점 추천 점수. 금리 점수는 그 항목 안에서 최저 0 ~ 최고 만점, 접근성은 오클랜드 지점+ATM 수(로그 눈금, 가장 많은 은행이 만점).</p>
      <p class="hint">${WD_KEY}</p>
      <div class="nb-rk-grid">
        <section class="nb-rk" aria-label="생활비 통장 순위"><h3>💳 생활비·수시입출금 통장</h3><p class="sub">조건 없이 언제든 넣고 빼는 통장. 매일 쓰니 ATM·지점이 가까운 게 중요해요 · ${wtxt(RK.daily)}</p>${list(RK.daily, 'daily')}${RK.dailyOut.length ? `<p class="nb-out">⚠️ 순위에서 뺌: ${RK.dailyOut.map((d) => `<b>${esc(d.bank)} ${esc(d.product)}</b>(${pct(d.rate)}) — ${esc(d.wd.t)}`).join(', ')}. 자주 꺼내 쓰면 수수료가 붙어 생활비 통장으로는 맞지 않고, 파킹통장 순위에는 있어요.</p>` : ''}</section>
        <section class="nb-rk" aria-label="파킹통장 순위"><h3>🅿️ 파킹통장 (잠시 맡겨 이자 받기)</h3><p class="sub">수시입출금·보너스·노티스 통장 중 은행마다 가장 좋은 상품. 금리 비중이 커요 · ${wtxt(RK.park)}</p>${list(RK.park, 'park')}</section>
        <section class="nb-rk" aria-label="정기예금 순위"><div class="nb-hd"><div><h3>🔒 정기예금</h3><p class="sub">만기까지 묶는 돈. 접근성은 조금만 반영 · ${wtxt(RK.td)}</p></div>${termSeg}</div>${list(RK.td, 'td')}</section>
        <section class="nb-rk" aria-label="접근성 순위"><h3>🏧 ATM·지점 접근성</h3><p class="sub">현금 인출·창구 업무가 잦다면. <span class="nb-key"><i style="background:var(--accent)"></i>지점</span><span class="nb-key"><i style="background:color-mix(in srgb,var(--accent) 38%,transparent)"></i>ATM</span></p>${list(RK.access, 'access')}</section>
      </div>
      <p class="hint">비은행 상품(Squirrel·Wedge)은 예금자보호가 달라 순위에서 뺐어요. 보너스 통장은 매달 조건을 지켰을 때 금리로 계산했어요. ‘비교 사이트’ 표시가 붙은 금리는 가입 전 은행 사이트에서 다시 확인하세요.</p>`;
  }

  // ── 금리 vs 접근성 산점도 ──
  function trade() {
    const box = $('#nb-trade'); if (!box) return;
    const rows = SC.filter((r) => r[tradeKey] != null), miss = SC.filter((r) => r[tradeKey] == null).map((r) => r.bank);
    const W = fitW(box, 640), H = W < 500 ? 260 : 300, L = 40, R = 14, T = 18, B = 34;
    const xmax = Math.max(...rows.map((r) => r.total)) * 1.08 || 1, x = (v) => L + Math.sqrt(v / xmax) * (W - L - R);
    const lo = Math.min(...rows.map((r) => r[tradeKey])), hi = Math.max(...rows.map((r) => r[tradeKey])), pad = Math.max(0.15, (hi - lo) * 0.15);
    const y0 = Math.floor((lo - pad) * 2) / 2, y1 = Math.ceil((hi + pad) * 2) / 2, y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
    let g = '';
    const step = y1 - y0 > 2 ? 1 : 0.5;
    for (let v = y0; v <= y1 + 1e-9; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--line)"/><text x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" class="ax">${v.toFixed(1)}%</text>`;
    [0, 10, 25, 50, 100, 150].filter((v) => v <= xmax).forEach((v) => { g += `<text x="${x(v).toFixed(1)}" y="${H - B + 16}" text-anchor="middle" class="ax">${v}</text>`; });
    g += `<text x="${W - R}" y="${H - 4}" text-anchor="end" class="ax">오클랜드 지점+ATM 수 →</text><text x="${W - R}" y="${T + 2}" text-anchor="end" class="ax">가깝고 금리도 높음 ↗</text>`;
    const pts = rows.map((r) => ({ r, cx: x(r.total), cy: y(r[tradeKey]) })).sort((a, b) => a.cy - b.cy), placed = [];
    // 이름표: 오른쪽 → 왼쪽 → 아래 → 위 순서로, 다른 이름표·점과 겹치지 않는 자리
    const hitDot = (x0, y0, w) => pts.some((q) => q.cx > x0 - 8 && q.cx < x0 + w + 8 && Math.abs(q.cy - (y0 - 4)) < 11);
    const hitLab = (x0, y0, w) => placed.some((q) => Math.abs(q.y - y0) < 14 && x0 < q.x + q.w && q.x < x0 + w);
    pts.forEach((p) => {
      const w = p.r.bank.length * 7 + 6;
      const cand = [[p.cx + 10, p.cy + 4], [p.cx - 10 - w, p.cy + 4], [p.cx - w / 2, p.cy + 20], [p.cx - w / 2, p.cy - 12]].filter(([x0]) => x0 >= 2 && x0 + w <= W - 2);
      let [lx, ly] = cand.find(([x0, y0]) => !hitLab(x0, y0, w) && !hitDot(x0, y0, w)) || cand.find(([x0, y0]) => !hitLab(x0, y0, w)) || cand[0] || [p.cx + 10, p.cy + 4];
      for (let k = 0; k < 6 && hitLab(lx, ly, w); k++) ly += 14;
      placed.push({ x: lx, y: ly, w }); p.lx = lx; p.ly = ly;
    });
    const top = rows.reduce((a, b) => (b[tradeKey] > a[tradeKey] ? b : a)), near = rows.reduce((a, b) => (b.total > a.total ? b : a));
    const dots = pts.map((p) => `<circle cx="${p.cx.toFixed(1)}" cy="${p.cy.toFixed(1)}" r="7" fill="${p.r.total > 0 ? 'var(--accent)' : 'var(--muted)'}" stroke="var(--surface)" stroke-width="2"/><text x="${p.lx.toFixed(1)}" y="${p.ly.toFixed(1)}" class="lb">${esc(p.r.bank)}</text>`).join('');
    box.innerHTML = `<div class="nb-hd"><div><h2>가까운 은행일수록 금리는 낮아요</h2><p class="hint">가로 = 오클랜드 지점+ATM 수, 세로 = 고른 상품의 그 은행 최고 금리. 오른쪽 위일수록 둘 다 좋아요.</p></div>
        <div class="seg" role="group" aria-label="비교할 금리">${Object.entries(MET).map(([k, l]) => `<button type="button" data-nbt="${k}" aria-pressed="${k === tradeKey}">${l}</button>`).join('')}</div></div>
      <p class="nb-say">${esc(MET[tradeKey])} 최고는 <b>${esc(top.bank)} ${pct(top[tradeKey])}</b>(지점·ATM ${top.total}곳), 가장 가까운 <b>${esc(near.bank)}</b>는 ${pct(near[tradeKey])}로 <b>${(top[tradeKey] - near[tradeKey]).toFixed(2)}%p</b> 낮아요.</p>
      <div class="nb-fig"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="은행별 오클랜드 지점·ATM 수와 ${esc(MET[tradeKey])}의 관계">${g}<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="var(--muted)" opacity=".5"/>${dots}<rect x="0" y="0" width="${W}" height="${H}" fill="transparent"/></svg><div class="nb-tip" hidden></div></div>
      <p class="hint">${miss.length ? `이 상품 자료가 없어 빠진 은행: ${esc(miss.join(', '))}` : '모든 은행이 표시됐어요.'}</p>`;
    hover($('svg', box), $('.nb-tip', box), W, (sx, sy) => {
      const p = pts.reduce((a, b) => ((b.cx - sx) ** 2 + (b.cy - sy) ** 2 < (a.cx - sx) ** 2 + (a.cy - sy) ** 2 ? b : a));
      if ((p.cx - sx) ** 2 + (p.cy - sy) ** 2 > 900) return null;
      return { x: p.cx, y: p.cy, html: `<b>${esc(p.r.bank)}</b><div><span>${esc(MET[tradeKey])}</span><span>${pct(p.r[tradeKey])}</span></div><div><span>오클랜드 지점</span><span>${p.r.branches}곳</span></div><div><span>ATM</span><span>${p.r.atms}곳</span></div>` };
    });
  }
  /** 공통 툴팁: find(svgX, svgY) → {x,y,html} | null */
  function hover(svg, tip, W, find) {
    const H = svg.viewBox.baseVal.height;
    const move = (ev) => {
      const r = svg.getBoundingClientRect(), sx = ((ev.clientX - r.left) / r.width) * W, sy = ((ev.clientY - r.top) / r.height) * H;
      const f = find(sx, sy); if (!f) { tip.hidden = true; return; }
      tip.innerHTML = f.html; tip.hidden = false;
      const px = (f.x / W) * r.width, py = (f.y / H) * r.height, tw = tip.offsetWidth;
      tip.style.left = `${Math.max(0, Math.min(r.width - tw, px + 12))}px`; tip.style.top = `${Math.max(0, py - 70)}px`;
    };
    svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move); svg.addEventListener('pointerleave', () => { tip.hidden = true; });
  }

  // ── 은행별 위치 지도 (작은 지도 5개) ──
  function maps() {
    const box = $('#nb-maps'); if (!box) return;
    const all = N.loc, q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(p * (s.length - 1))]; };
    const lats = all.map((r) => r[2]), lons = all.map((r) => r[3]);
    const la0 = q(lats, 0.03), la1 = q(lats, 0.97), lo0 = q(lons, 0.03), lo1 = q(lons, 0.97), k = Math.cos(((la0 + la1) / 2) * Math.PI / 180);
    const W = 200, H = 210, P = 8, sx = (W - 2 * P) / ((lo1 - lo0) * k), sy = (H - 2 * P) / (la1 - la0), s = Math.min(sx, sy);
    const ox = (W - (lo1 - lo0) * k * s) / 2, oy = (H - (la1 - la0) * s) / 2;
    const pr = (la, lo) => [ox + (lo - lo0) * k * s, oy + (la1 - la) * s];
    const top5 = ACC.slice(0, 5);
    box.innerHTML = `<h2>오클랜드 어디에 지점·ATM이 있나</h2><p class="hint">은행별 위치(진한 색). 회색은 다른 은행 위치라 오클랜드 모양을 보여 줘요. 점을 누르면 동네 이름이 나와요.</p>
      <div class="legend"><span><svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4" fill="none" stroke="var(--accent)" stroke-width="2"/></svg>지점</span><span><svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="3" fill="var(--accent)"/></svg>ATM</span><span><svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="2" fill="var(--muted)" opacity=".5"/></svg>다른 은행</span></div>
      <div class="nb-maps">${top5.map((b) => `<div class="nb-map"><b>${esc(b.bank)}</b><small>지점 ${b.branches} · ATM ${b.atms}</small><div class="nb-fig" data-bank="${esc(b.bank)}"></div></div>`).join('')}</div>`;
    box.querySelectorAll('.nb-fig').forEach((fig) => {
      const bank = fig.dataset.bank, mine = [];
      let bg = '', fg = '';
      for (const r of all) {
        const [x, y] = pr(r[2], r[3]); if (x < -5 || x > W + 5 || y < -5 || y > H + 5) continue;
        if (r[0] !== bank) bg += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.5" fill="var(--muted)" opacity=".45"/>`;
        else { mine.push({ r, x, y }); fg += r[1] === 'B' ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="none" stroke="var(--accent)" stroke-width="2"/>` : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="var(--accent)"/>`; }
      }
      fig.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(bank)} 오클랜드 지점·ATM 위치">${bg}${fg}<rect width="${W}" height="${H}" fill="transparent"/></svg><div class="nb-tip" hidden></div>`;
      hover($('svg', fig), $('.nb-tip', fig), W, (px, py) => {
        if (!mine.length) return null;
        const d = mine.reduce((a, b) => ((b.x - px) ** 2 + (b.y - py) ** 2 < (a.x - px) ** 2 + (a.y - py) ** 2 ? b : a));
        if ((d.x - px) ** 2 + (d.y - py) ** 2 > 400) return null;
        return { x: d.x, y: d.y, html: `<b>${esc(bank)} ${d.r[1] === 'B' ? '지점' : 'ATM'}</b><div><span>${esc(d.r[4] || '주소 없음')}</span></div>` };
      });
    });
  }

  // ── 접근성 막대 + 통장 유형별 금리 ──
  function bars() {
    const box = $('#nb-bars'); if (!box) return;
    const amax = Math.max(...ACC.map((r) => r.total)) || 1;
    const acc = ACC.map((r) => `<div class="nb-row"><span class="n">${esc(r.bank)}</span><div class="nb-tr st">${r.branches ? `<i style="width:${(r.branches / amax * 100).toFixed(1)}%;background:var(--accent)" title="지점 ${r.branches}"></i>` : ''}${r.atms ? `<i style="width:${(r.atms / amax * 100).toFixed(1)}%;background:color-mix(in srgb,var(--accent) 38%,transparent)" title="ATM ${r.atms}"></i>` : ''}</div><span class="v">${r.branches} + ${r.atms}</span></div>`).join('');
    const smax = Math.max(...N.sv.map((r) => r.rate));
    const types = TYPES.map(([type, sub]) => {
      const rows = N.sv.filter((r) => r.type === type).sort((a, b) => b.rate - a.rate); if (!rows.length) return '';
      return `<div class="nb-grp"><h3>${type} <small>${sub}</small></h3>${rows.map((r) => `<div class="nb-row"><span class="n">${esc(r.provider)}<small>${esc(r.product.replace(/ \(PIE[^)]*\)/, ''))}${r.pie ? ' <em class="nb-tag">PIE</em>' : ''}${r.wd && r.wd.k !== 'free' && r.wd.k !== 'notice' ? ` ${WD_IC[r.wd.k]}` : ''}</small></span>
        <div class="nb-tr" title="${esc(r.cond)}"><i style="width:${(r.rate / smax * 100).toFixed(1)}%;background:${r.bank ? 'var(--accent)' : 'var(--muted)'}"></i>${r.base != null ? `<u style="left:calc(${(r.base / smax * 100).toFixed(1)}% - 1px)" title="기본 금리 ${pct(r.base)}"></u>` : ''}</div><span class="v">${pct(r.rate)}</span></div>`).join('')}</div>`;
    }).join('');
    const accH = `<h2>은행별 오클랜드 지점·ATM 수</h2><p class="hint">진한 막대 = 지점, 옅은 막대 = 따로 있는 ATM</p><div class="nb-grp">${acc}</div>`;
    const typH = `<h2>통장 유형별 금리</h2><p class="hint">막대 = 받을 수 있는 최고 금리, 검은 눈금 = 조건을 못 지켰을 때 기본 금리, 회색 = 은행이 아닌 회사</p>`;
    const ab = $('#nb-acc');   // 묶음(지점·ATM / NZD 예금)이 달라 따로 그림. 칸이 없으면 예전처럼 한 칸에 둘
    if (ab) { ab.innerHTML = accH; box.innerHTML = `${typH}<div class="nb-tg">${types}</div>`; }
    else box.innerHTML = `<div class="nb-two"><div>${accH}</div><div>${typH}${types}</div></div>`;
  }

  // ── 정기예금 기간별 곡선 (주요 은행, 하나 강조) ──
  function curve() {
    const box = $('#nb-curve'); if (!box) return;
    const rows = N.td.filter((r) => TERMS.every(([k]) => r[k] != null));
    if (!curveBank || !rows.some((r) => r.bank === curveBank)) curveBank = rows.reduce((a, b) => (b.y1 > a.y1 ? b : a)).bank;
    const W = fitW(box, 640), H = W < 500 ? 250 : 280, L = 40, R = 92, T = 14, B = 28;
    const all = rows.flatMap((r) => TERMS.map(([k]) => r[k])), y0 = Math.floor(Math.min(...all) * 2) / 2, y1 = Math.ceil(Math.max(...all) * 2) / 2;
    const x = (i) => L + 12 + (i / (TERMS.length - 1)) * (W - L - R - 24), y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
    let g = '';
    for (let v = y0; v <= y1 + 1e-9; v += 0.5) g += `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--line)"/><text x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" class="ax">${v.toFixed(1)}%</text>`;
    TERMS.forEach(([, l], i) => { if (W < 500 && i % 2 && i !== TERMS.length - 1) return; g += `<text x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" class="ax">${l}</text>`; });
    const sorted = rows.slice().sort((a, b) => (a.bank === curveBank) - (b.bank === curveBank));
    const lines = sorted.map((r) => {
      const on = r.bank === curveBank, c = on ? 'var(--accent)' : 'var(--muted)', pts = TERMS.map(([k], i) => [x(i), y(r[k])]);
      return `<path d="M${pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join('L')}" fill="none" stroke="${c}" stroke-width="${on ? 2.5 : 1.5}" opacity="${on ? 1 : 0.55}"/>${on ? pts.map(([a, b]) => `<circle cx="${a.toFixed(1)}" cy="${b.toFixed(1)}" r="4" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/>`).join('') : ''}`;
    }).join('');
    const ends = rows.map((r) => ({ bank: r.bank, v: r.y5, y: y(r.y5) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
    const lab = ends.map((e) => `<text x="${(x(TERMS.length - 1) + 10).toFixed(1)}" y="${(e.y + 4).toFixed(1)}" class="lb${e.bank === curveBank ? ' on' : ''}">${esc(e.bank)} ${e.v.toFixed(2)}</text>`).join('');
    const cb = rows.find((r) => r.bank === curveBank), gap = cb.y5 - cb.m3;
    box.innerHTML = `<div class="nb-hd"><div><h2>정기예금은 오래 묶을수록 금리가 올라요</h2><p class="hint">주요 은행 기간별 금리(만기 일시 지급). 은행을 고르면 강조돼요. 그래프에 대면 기간별 금리가 나와요.</p></div>
        <div class="seg" role="group" aria-label="강조할 은행">${rows.map((r) => `<button type="button" data-nbc="${esc(r.bank)}" aria-pressed="${r.bank === curveBank}">${esc(r.bank)}</button>`).join('')}</div></div>
      <p class="nb-say"><b>${esc(curveBank)}</b>은 3개월 ${pct(cb.m3)} → 5년 ${pct(cb.y5)}로 <b>${gap.toFixed(2)}%p</b> 올라요. 1년 금리 ${pct(cb.y1)}, 최소 ${nz0(cb.min)}부터. ${tag(TERMS.every(([k]) => isOff(cb, k)))}</p>
      <div class="nb-fig"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="주요 은행 정기예금 기간별 금리">${g}${lines}${lab}<line class="gd" y1="${T}" y2="${H - B}" stroke="var(--ink)" opacity=".3" style="display:none"/><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent"/></svg><div class="nb-tip" hidden></div></div>`;
    const svg = $('svg', box), gd = $('.gd', box);
    hover(svg, $('.nb-tip', box), W, (sx) => {
      if (sx < L || sx > W - R) { gd.style.display = 'none'; return null; }
      const i = Math.max(0, Math.min(TERMS.length - 1, Math.round(((sx - L - 12) / (W - L - R - 24)) * (TERMS.length - 1))));
      gd.setAttribute('x1', x(i)); gd.setAttribute('x2', x(i)); gd.style.display = '';
      const k = TERMS[i][0], list = rows.map((r) => [r.bank, r[k], isOff(r, k)]).sort((a, b) => b[1] - a[1]);
      return { x: x(i), y: T + 70, html: `<b>${TERMS[i][1]} 정기예금</b>${list.map(([b, v, o]) => `<div${b === curveBank ? ' style="font-weight:600"' : ''}><span>${esc(b)}${o ? ' ✓' : ''}</span><span>${pct(v)}</span></div>`).join('')}<small>✓ 은행 공식 페이지</small>` };
    });
    svg.addEventListener('pointerleave', () => { gd.style.display = 'none'; });
  }

  // ── 표 ──
  function tables() {
    const box = $('#nb-tbl'); if (!box) return;
    const heat = (v, lo, hi) => (v == null || hi === lo ? '' : ` style="background:color-mix(in srgb,var(--accent) ${Math.round(8 + 40 * (v - lo) / (hi - lo))}%,transparent)"`);
    const cols = [['branches', '지점'], ['atms', 'ATM'], ['call', '수시입출금'], ['bonus', '보너스'], ['notice', '노티스'], ['y1', '정기 1년'], ['y5', '정기 5년']];
    const ext = Object.fromEntries(cols.map(([c]) => { const v = SC.map((r) => r[c]).filter((x) => x != null); return [c, [Math.min(...v), Math.max(...v)]]; }));
    const score = SC.map((r) => `<tr><td>${esc(r.bank)}</td>${cols.map(([c]) => { const v = r[c]; return `<td class="r num${v != null && v === ext[c][1] ? ' nb-best' : ''}"${heat(v, ...ext[c])}>${v == null ? '–' : c === 'branches' || c === 'atms' ? v : pct(v)}</td>`; }).join('')}</tr>`).join('');
    const tx = Object.fromEntries(TERMS.map(([k]) => { const v = N.td.map((r) => r[k]).filter((x) => x != null); return [k, [Math.min(...v), Math.max(...v)]]; }));
    const td = N.td.map((r) => `<tr><td>${esc(r.bank)} <small>${esc(r.group)}</small></td>${TERMS.map(([k]) => `<td class="r num${r[k] != null && r[k] === tx[k][1] ? ' nb-best' : ''}"${heat(r[k], ...tx[k])}>${r[k] != null && isOff(r, k) ? '<i class="nb-ck" title="공식 페이지 확인">✓</i>' : ''}${pct(r[k])}</td>`).join('')}<td class="r num">${nz0(r.min)}</td><td>${srcA(r.src)}</td></tr>`).join('');
    const sv = N.sv.slice().sort((a, b) => b.rate - a.rate).map((r) => `<tr><td>${esc(r.provider)}</td><td style="white-space:normal;min-width:140px">${esc(r.product)}</td><td>${esc(r.type)}</td><td class="r num">${pct(r.rate)}</td><td class="r num">${pct(r.base)}</td><td style="white-space:normal;min-width:180px"><small>${esc(r.cond)}</small></td><td style="white-space:normal;min-width:170px">${r.wd ? wdTag(r.wd, 1) : '<small>확인 안 됨</small>'}</td><td>${tag(isOff(r))}</td><td>${srcA(r.src)}</td></tr>`).join('');
    const os = { ok: '✓ 공식 확인', na: '⚠️ 금리 안 보임', blocked: '⛔ 자동 접속 차단' };
    const chips = (N.official || []).map((o) => `<li class="nb-st ${o.st}" title="${esc(o.why)}"><b>${esc(o.bank)}</b> ${os[o.st] || ''}<small>${esc(o.why)}</small></li>`).join('');
    box.innerHTML = `<h2>은행 한눈에 비교</h2>${chips ? `<details class="vt" open><summary>금리 근거: 은행 공식 페이지 확인 현황 (${(N.official || []).filter((o) => o.st === 'ok').length}/${(N.official || []).length})</summary><ul class="nb-sts">${chips}</ul><p class="hint">공식 확인이 안 된 은행은 비교 사이트 값이에요. 매주 공식 페이지를 다시 읽어요.</p></details>` : ''}<p class="hint">색이 진할수록 그 열에서 좋은 값, 굵게 = 1위. 지점·ATM은 오클랜드 기준, 금리는 그 은행 상품 중 최고.</p>
      <div class="tbl"><table><thead><tr><th>은행</th>${cols.map(([, l]) => `<th class="r">${l}</th>`).join('')}</tr></thead><tbody>${score}</tbody></table></div>
      <details class="vt"><summary>은행별 정기예금 금리표 (기간 전체)</summary><div class="tbl"><table><thead><tr><th>은행</th>${TERMS.map(([, l]) => `<th class="r">${l}</th>`).join('')}<th class="r">최소 금액</th><th>출처</th></tr></thead><tbody>${td}</tbody></table></div><p class="hint"><i class="nb-ck">✓</i> = 은행 공식 페이지에서 확인한 값, 표시 없는 칸은 비교 사이트 값. 중소형 은행은 6개월·1년·2년만 확인했어요.</p></details>
      <details class="vt"><summary>통장 상품 전체 (${N.sv.length}) · 출금 조건 포함</summary><p class="hint">${WD_KEY}</p><div class="tbl"><table><thead><tr><th>은행·회사</th><th>상품</th><th>유형</th><th class="r">최고</th><th class="r">기본</th><th>조건</th><th>출금</th><th>근거</th><th>출처</th></tr></thead><tbody>${sv}</tbody></table></div></details>`;
  }

  // ── 세후 이자 계산기 ──
  function calc() {
    const box = $('#nb-calc'); if (!box) return;
    if (!$('#nb-amt', box)) {
      box.innerHTML = `<h2>내 돈이면 1년 세후 이자는?</h2><p class="hint">이자소득세(RWT)는 소득 구간 세율로, PIE 상품은 PIR(10.5·17.5·28%)로 떼요. 세율은 '🧾 이자 세율'에 버는 돈을 넣으면 알아서 골라져요. 정기예금은 1년 만기, 통장은 금리가 1년 내내 같다고 가정한 대략값이에요.</p>
        <div class="calc"><label for="nb-amt">맡길 금액 (NZ$)<input id="nb-amt" type="text" inputmode="numeric" autocomplete="off" value="${amt.toLocaleString('en-NZ')}" data-num><small class="nb-amt-ko" id="nb-amt-ko"></small></label>
          ${taxField('nb-tax')}</div>
        <div id="nb-res"></div>`;
      $('#nb-amt', box).addEventListener('input', (e) => { const v = Number(String(e.target.value).replace(/[^\d.]/g, '')); if (v >= 0) { amt = v; res(); amtKo(); } });
      if (!root.FXTax) $('#nb-tax', box).addEventListener('change', (e) => { tax = +e.target.value; res(); const o = $('#nb-utax'); if (o) { o.value = String(tax); usdRes(); } });
    }
    res(); amtKo();
  }
  // 큰 금액도 읽기 쉽게: 한국식 단위(만·억) + 원화 환산(환율 자료가 있을 때)
  function amtKo() {
    const el = $('#nb-amt-ko'); if (!el) return;
    const u = (n) => { n = Math.round(n); if (n < 1e4) return n.toLocaleString('ko-KR'); const jo = Math.floor(n / 1e12), eok = Math.floor((n % 1e12) / 1e8), man = Math.floor((n % 1e8) / 1e4);
      return [jo && `${jo.toLocaleString('ko-KR')}조`, eok && `${eok.toLocaleString('ko-KR')}억`, man && `${man.toLocaleString('ko-KR')}만`].filter(Boolean).join(' '); };
    const fx = root.__FX && root.__FX.pairs && root.__FX.pairs.KRW && root.__FX.pairs.KRW.last;
    el.textContent = amt > 0 ? `NZ$ ${u(amt)}${fx ? ` · 약 ${u(amt * fx)} 원` : ''}` : '';
  }
  function res() {
    const T = TX(), L = afterTax(N.td, N.sv, amt, T.bank, T.pie).slice(0, 8), mxv = L.length ? L[0].net : 1;
    const near = (b) => { const r = ACC.find((x) => x.bank === b); return r ? `지점 ${r.branches}·ATM ${r.atms}` : '오클랜드 지점 없음'; };
    $('#nb-res').innerHTML = L.length ? `<div class="nb-grp">${L.map((d, i) => `<div class="nb-row r3"><span class="n">${i === 0 ? '🥇 ' : ''}${esc(d.name)}<small>${pct(d.rate)} · ${esc(d.kind)}${d.pie ? ` · PIE 세율 ${(d.t * 100).toFixed(1)}%` : ''}${d.bonus ? ' · 조건 충족 시' : ''} · ${near(d.bank)}${d.wd && (d.wd.k === 'fee' || d.wd.k === 'bonus') ? ` · ${WD_IC[d.wd.k]} ${esc(d.wd.t)}` : ''}</small></span>
        <div class="nb-tr"><i style="width:${(d.net / mxv * 100).toFixed(1)}%;background:${i === 0 ? 'var(--accent)' : 'color-mix(in srgb,var(--accent) 45%,transparent)'}"></i></div><span class="v"><b>${nz0(d.net)}</b></span></div>`).join('')}</div>
      <p class="hint">1위와 8위 차이 ${nz0(L[0].net - L[L.length - 1].net)}/년. 비은행 상품(Squirrel·Wedge)은 예금자보호 대상인지 따로 확인하세요.</p>` : '<p class="hint">금액을 넣어 주세요.</p>';
  }

  // ── 💵 USD 외화예금: 은행별 외화통장 금리 · 기간별 USD vs NZD · 환율 효과 · 계산기 · 표 ──
  let uamt = 20000;
  const usdN = (v) => Math.round(v).toLocaleString('en-NZ');
  const fxUsd = () => (root.__FX && root.__FX.pairs && root.__FX.pairs.USD && root.__FX.pairs.USD.last) || null;
  const sgn = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`;
  const UQ = '<span class="nb-cmp" title="은행 사이트가 자동 접속을 막아 검색 결과로만 확인">검색 결과 · 확인 필요</span>';
  const uTag = (r) => (r.st === 'ok' ? OFF : r.st === 'srch' ? UQ : '<span class="nb-cmp">금리 확인 못 함</span>');
  const uFee = (r) => (r.fee ? `월 수수료 USD ${r.fee.toFixed(2)}${r.waive ? `(평균 잔액 ${usdN(r.waive)} 넘으면 환급)` : ''}` : '');
  const uCond = (r) => [r.min ? `USD ${usdN(r.min)} 이상` : '', r.fee ? `월 수수료 USD ${r.fee.toFixed(2)}` : ''].filter(Boolean).join(' · ');
  const uMemo = (r) => [r.min ? `이자: USD ${usdN(r.min)} 이상` : r.minT || '', r.open ? `개설 USD ${usdN(r.open)}부터` : '', uFee(r) || r.feeT || '', r.pay || '', r.need || '', r.call === 0 && r.noInt ? r.noInt : ''].filter(Boolean).join(' · ');
  function usd() {
    const box = $('#nb-usd'), U = N && N.usd; if (!box) return;
    if (!U || !Array.isArray(U.rows) || !U.rows.length) { box.hidden = true; return; }
    box.hidden = false;
    if (!$('.nb-umain', box)) box.innerHTML = '<div class="nb-umain"></div><div class="nb-ucalc"></div><div class="nb-utbl"></div>';
    const rows = U.rows, ok = rows.filter((r) => r.st === 'ok' && r.call > 0).sort((a, b) => b.call - a.call);
    const tdB = rows.filter((r) => r.td && r.td.d365 != null).sort((a, b) => b.td.d365 - a.td.d365)[0];
    const zero = rows.filter((r) => r.call === 0).map((r) => r.bank), srch = rows.filter((r) => r.st === 'srch' && r.call != null);
    const nz1 = BEST.td12 || {}, S = root.__FX && root.__FX.series, FX = S && S.USD ? fxHold(S.d, S.USD) : null;
    let lead = '';
    if (ok.length) lead += `공식 확인된 외화통장(수시) 금리는 ${ok.map((r) => `<b>${esc(r.bank)} ${pct(r.call)}</b>${uCond(r) ? `(${esc(uCond(r))})` : ''}`).join(', ')}${tdB ? '이고, ' : '예요. '}`;
    if (tdB) lead += `1년 묶는 <b>${esc(tdB.bank)} 외화 정기예금은 ${pct(tdB.td.d365)}</b>${tdB.tdMin ? `(USD ${usdN(tdB.tdMin)}부터)` : ''}예요. `;
    if (zero.length) lead += `${esc(zero.join('·'))} 외화계좌는 이자가 없어요. `;
    if (srch.length) lead += `${srch.map((r) => `${esc(r.bank)}는 검색 결과 ${pct(r.call)}`).join(', ')}인데 공식 확인은 못 했어요.`;
    const tile = (label, v, sub, t) => `<div class="nb-k"><span>${label}</span><b>${v}</b><small>${esc(sub)}${t ? ` ${t}` : ''}</small></div>`;
    const tiles = [
      ok[0] ? tile('외화통장(수시) 최고', pct(ok[0].call), `${ok[0].bank}${uCond(ok[0]) ? ` · ${uCond(ok[0])}` : ''}`, OFF) : '',
      tdB ? tile('외화 정기예금 1년', pct(tdB.td.d365), `${tdB.bank}${tdB.tdMin ? ` · USD ${usdN(tdB.tdMin)}부터` : ''}`, tdB.st === 'ok' ? OFF : UQ) : '',
      nz1.value != null ? tile('비교: NZD 정기예금 1년 최고', pct(nz1.value), nz1.who, tag(nz1.off)) : '',
      FX ? tile('비교: 환율만의 지난 1년', sgn(FX.last.r), `USD로 들고 있었다면 NZD 기준 (${FX.last.from.slice(0, 7).replace('-', '.')}→${FX.last.to.slice(0, 7).replace('-', '.')})`) : '',
    ].join('');
    const cmax = Math.max(...rows.map((r) => r.call || 0), 0.5);
    const ord = { ok: 0, srch: 1, na: 2 };
    const bars = rows.slice().sort((a, b) => (ord[a.st] ?? 3) - (ord[b.st] ?? 3) || (b.call ?? -1) - (a.call ?? -1)).map((r) => {
      const w = r.call > 0 ? (r.call / cmax) * 100 : 0, sub = r.call == null ? '공개 금리 확인 못 함' : r.call === 0 ? r.noInt || '이자 없음' : uCond(r) || (r.minT ? '최소 잔액 조건 있을 수 있음' : '');
      const mark = r.st === 'ok' ? ' <i class="nb-ck" title="은행 공식 페이지에서 확인">✓</i>' : r.st === 'srch' ? ' <i class="nb-uq" title="검색 결과 — 공식 확인 못 함">?</i>' : '';
      return `<div class="nb-row"><span class="n">${esc(r.bank)}<small>${esc(sub)}</small></span><div class="nb-tr" title="${esc(`${r.bank} 외화통장 ${r.call == null ? '금리 확인 못 함' : pct(r.call)}`)}">${w ? `<i class="${r.st === 'ok' ? '' : 'nb-hatch'}" style="width:${w.toFixed(1)}%;background:var(--accent)"></i>` : ''}</div><span class="v">${r.call == null ? '–' : pct(r.call)}${mark}</span></div>`;
    }).join('');
    const A = rows.find((r) => r.td && r.call != null);
    $('.nb-umain', box).innerHTML = `<div class="nb-hd"><div><h2>💵 USD 외화예금 — 달러로 넣어 두면 이자는?</h2><p class="hint">뉴질랜드 은행에 미국 달러를 그대로 넣어 둘 때 받는 연 이율(세전)이에요. ${OFF} = 은행 공식 페이지에서 ${esc(U.checked)} 확인 · 매주 자동 재확인 · 가입 전 은행에 다시 확인하세요.</p></div></div>
      <p class="nb-say">${lead}</p>
      <div class="nb-kpis">${tiles}</div>
      <div class="nb-two">
        <div><h3 class="nb-uh">은행별 외화통장(수시) 금리</h3><p class="hint">막대 = 연 금리(세전). ✓ 공식 페이지 확인 은행이 먼저, 빗금·? = 검색 결과(공식 확인 못 함)</p><div class="nb-grp">${bars}</div></div>
        ${A ? `<div><h3 class="nb-uh">기간별: USD vs NZD <small>${esc(A.bank)} 같은 은행</small></h3><p class="hint">수시 = 통장, 나머지 = 정기예금. 그래프에 대면 기간별 금리가 나와요.</p>
          <div class="nb-ukey"><span class="nb-key"><i style="background:var(--accent)"></i>USD 외화</span><span class="nb-key"><i class="d"></i>NZD 일반</span></div><div class="nb-fig nb-ucurve"></div></div>` : ''}
      </div>
      ${FX && tdB ? `<h3 class="nb-uh">이자보다 환율이 더 크게 움직여요</h3>
      <p class="hint">USD를 1년 들고 있다가 NZD로 바꿨을 때 환율만으로 생긴 손익(ECB 기준환율, 환전 수수료 제외)이에요. 최근 1년 사이에 끝난 1년 구간 ${FX.n}개가 <b>${sgn(FX.lo)} ~ ${sgn(FX.hi)}</b>로, 폭(${(FX.hi - FX.lo).toFixed(1)}%p)이 1년 이자 ${pct(tdB.td.d365)}의 ${((FX.hi - FX.lo) / tdB.td.d365).toFixed(1)}배예요.</p>
      <div class="nb-ukey"><span class="nb-key"><i class="rg"></i>환율만의 1년 결과 범위</span><span class="nb-key"><i class="dot"></i>지난 1년</span><span class="nb-key"><i style="background:var(--accent);height:10px!important"></i>${esc(tdB.bank)} 1년 외화 정기예금 이자(세전)</span></div>
      <div class="nb-fig nb-ufx"></div>` : ''}`;
    if (A) usdCurve($('.nb-ucurve', box), A);
    if (FX && tdB) usdFx($('.nb-ufx', box), FX, tdB);
    usdCalc(box); usdRes(); usdTable(box, U);
  }
  // 같은 은행의 USD(외화통장 + 외화 정기예금) vs NZD(수시 통장 + 정기예금) 기간별 금리
  function usdCurve(el, A) {
    const nzT = N.td.find((r) => r.bank === A.bank) || {}, nzC = N.sv.filter((r) => r.provider === A.bank && r.type === '수시입출금').sort((a, b) => b.rate - a.rate)[0];
    const X = [['call', '수시']].concat(UTERMS), U1 = { call: A.call, ...A.td }, N1 = { call: nzC ? nzC.rate : null, d90: nzT.m3, d180: nzT.m6, d365: nzT.y1 };
    const NL = { call: nzC ? `${nzC.product} 통장` : '', d90: '3개월 정기예금', d180: '6개월 정기예금', d365: '1년 정기예금' };
    const W = Math.max(300, Math.min(560, el.clientWidth || 520)), H = 220, L = 38, R = 74, T = 12, B = 26;
    const vals = [...Object.values(U1), ...Object.values(N1)].filter((v) => v != null), top = Math.ceil((Math.max(...vals) + 0.25) * 2) / 2;
    const x = (i) => L + 10 + (i / (X.length - 1)) * (W - L - R - 20), y = (v) => T + (1 - v / top) * (H - T - B);
    let g = '';
    for (let v = 0; v <= top + 1e-9; v += 1) g += `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--line)"/><text x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" class="ax">${v}%</text>`;
    X.forEach(([, l], i) => { g += `<text x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" class="ax">${l}</text>`; });
    const pts = (V) => X.map(([k], i) => (V[k] != null ? [x(i), y(V[k]), V[k]] : null)).filter(Boolean), line = (p) => `M${p.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join('L')}`;
    const pu = pts(U1), pn = pts(N1);
    const nzd = pn.length ? `${pn.length > 1 ? `<path d="${line(pn)}" fill="none" stroke="var(--muted)" stroke-width="2" stroke-dasharray="5 4"/>` : ''}${pn.map(([a, b]) => `<circle cx="${a.toFixed(1)}" cy="${b.toFixed(1)}" r="4" fill="var(--surface)" stroke="var(--muted)" stroke-width="2"/>`).join('')}` : '';
    const us = `<path d="${line(pu)}" fill="none" stroke="var(--accent)" stroke-width="2.5"/>${pu.map(([a, b]) => `<circle cx="${a.toFixed(1)}" cy="${b.toFixed(1)}" r="4" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/>`).join('')}`;
    const eu = pu[pu.length - 1], en = pn.length ? pn[pn.length - 1] : null;
    let yu = eu[1], yn = en ? en[1] : 0;
    if (en && Math.abs(yu - yn) < 15) { const m = (yu + yn) / 2; if (yu <= yn) { yu = m - 7.5; yn = m + 7.5; } else { yn = m - 7.5; yu = m + 7.5; } }
    const lab = `<text x="${(eu[0] + 9).toFixed(1)}" y="${(yu + 4).toFixed(1)}" class="lb on">USD ${eu[2].toFixed(2)}</text>${en ? `<text x="${(en[0] + 9).toFixed(1)}" y="${(yn + 4).toFixed(1)}" class="lb">NZD ${en[2].toFixed(2)}</text>` : ''}`;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(A.bank)} USD 외화예금과 NZD 예금 기간별 금리">${g}${nzd}${us}${lab}<line class="gd" y1="${T}" y2="${H - B}" stroke="var(--ink)" opacity=".3" style="display:none"/><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent"/></svg><div class="nb-tip" hidden></div>`;
    const svg = $('svg', el), gd = $('.gd', el);
    hover(svg, $('.nb-tip', el), W, (sx) => {
      if (sx < L || sx > W - R + 12) { gd.style.display = 'none'; return null; }
      const i = Math.max(0, Math.min(X.length - 1, Math.round(((sx - L - 10) / (W - L - R - 20)) * (X.length - 1)))), k = X[i][0];
      gd.setAttribute('x1', x(i)); gd.setAttribute('x2', x(i)); gd.style.display = '';
      return { x: x(i), y: T + 60, html: `<b>${X[i][1]}</b><div><span>USD ${k === 'call' ? '외화통장' : '외화 정기예금'}</span><span>${pct(U1[k])}</span></div><div><span>NZD ${esc(NL[k] || '')}</span><span>${N1[k] != null ? pct(N1[k]) : '자료 없음'}</span></div>${U1[k] != null && N1[k] != null ? `<small>USD ${U1[k] >= N1[k] ? '+' : '−'}${Math.abs(U1[k] - N1[k]).toFixed(2)}%p</small>` : ''}` };
    });
    svg.addEventListener('pointerleave', () => { gd.style.display = 'none'; });
  }
  // 환율만의 1년 결과 범위(회색 띠) · 지난 1년(점) · 1년 외화 정기예금 이자(색 막대) — 한 축(%)
  function usdFx(el, FX, tdB) {
    const rate = tdB.td.d365, W = Math.max(300, Math.min(960, el.clientWidth || 640)), H = 96, L = 10, R = 10, r1 = 30, r2 = 62;
    const a = Math.floor((Math.min(FX.lo, 0) - 1) / 2) * 2, b = Math.ceil((Math.max(FX.hi, rate) + 1) / 2) * 2, x = (v) => L + ((v - a) / (b - a)) * (W - L - R), step = b - a > 16 ? 4 : 2;
    let g = '';
    for (let v = a; v <= b + 1e-9; v += step) g += `<line x1="${x(v).toFixed(1)}" x2="${x(v).toFixed(1)}" y1="10" y2="${H - 20}" stroke="${v === 0 ? 'var(--muted)' : 'var(--line)'}"/><text x="${x(v).toFixed(1)}" y="${H - 5}" text-anchor="middle" class="ax">${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}%</text>`;
    const lx = x(FX.last.r), anc = lx > W * 0.75 ? 'end' : lx < W * 0.25 ? 'start' : 'middle';
    const marks = `<rect x="${x(FX.lo).toFixed(1)}" y="${r1 - 6}" width="${Math.max(2, x(FX.hi) - x(FX.lo)).toFixed(1)}" height="12" rx="4" fill="color-mix(in srgb,var(--muted) 32%,transparent)"/>
      <text x="${(x(FX.lo) - 4).toFixed(1)}" y="${r1 + 4}" text-anchor="end" class="lb">${sgn(FX.lo)}</text>${x(FX.hi) - lx > 30 ? `<text x="${(x(FX.hi) + 4).toFixed(1)}" y="${r1 + 4}" class="lb">${sgn(FX.hi)}</text>` : ''}
      <circle cx="${lx.toFixed(1)}" cy="${r1}" r="6" fill="var(--ink)" stroke="var(--surface)" stroke-width="2"/><text x="${lx.toFixed(1)}" y="${r1 - 11}" text-anchor="${anc}" class="lb">지난 1년 ${sgn(FX.last.r)}</text>
      <rect x="${x(0).toFixed(1)}" y="${r2 - 6}" width="${Math.max(2, x(rate) - x(0)).toFixed(1)}" height="12" rx="4" fill="var(--accent)"/><text x="${(x(rate) + 5).toFixed(1)}" y="${r2 + 4}" class="lb on">이자 ${rate.toFixed(2)}%</text>`;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="USD 1년 보유 시 환율만의 결과 범위 ${sgn(FX.lo)}에서 ${sgn(FX.hi)}, 지난 1년 ${sgn(FX.last.r)}, 1년 외화 정기예금 이자 ${rate.toFixed(2)}%">${g}${marks}<rect x="0" y="0" width="${W}" height="${H - 20}" fill="transparent"/></svg><div class="nb-tip" hidden></div>`;
    hover($('svg', el), $('.nb-tip', el), W, (sx, sy) => (sy < (r1 + r2) / 2
      ? { x: lx, y: r1 + 40, html: `<b>USD를 1년 들고 있었다면 (환율만)</b><div><span>지난 1년 ${esc(FX.last.from)} → ${esc(FX.last.to)}</span><span>${sgn(FX.last.r)}</span></div><div><span>최근 1년 사이 끝난 ${FX.n}개 구간</span><span>${sgn(FX.lo)} ~ ${sgn(FX.hi)}</span></div><small>ECB 기준환율 · 환전 수수료 제외 · + = NZD로 바꿀 때 이득</small>` }
      : { x: x(rate), y: r2 + 40, html: `<b>${esc(tdB.bank)} 1년 외화 정기예금</b><div><span>세전</span><span>${pct(rate)}</span></div><div><span>세후 (세율 ${TX().bank}%)</span><span>${pct(rate * (1 - TX().bank / 100))}</span></div>` }));
  }
  function usdCalc(box) {
    const el = $('.nb-ucalc', box); if (!el || $('#nb-uamt', el)) return;
    el.innerHTML = `<h3 class="nb-uh">내 USD를 1년 맡기면? <small>세후 · 수수료 뺌</small></h3><p class="hint">통장은 금리가 1년 내내 같다고 가정한 대략값이에요. 이자에서 고른 세율만큼 세금을 떼요.</p>
      <div class="calc"><label for="nb-uamt">맡길 금액 (USD)<input id="nb-uamt" type="text" inputmode="numeric" autocomplete="off" value="${uamt.toLocaleString('en-NZ')}" data-num><small class="nb-amt-ko" id="nb-uamt-nz"></small></label>
        ${taxField('nb-utax')}</div>
      <div id="nb-ures" aria-live="polite"></div>`;
    $('#nb-uamt', el).addEventListener('input', (e) => { const v = Number(String(e.target.value).replace(/[^\d.]/g, '')); if (v >= 0) { uamt = v; usdRes(); } });
    if (!root.FXTax) $('#nb-utax', el).addEventListener('change', (e) => { tax = +e.target.value; usdRes(); res(); const o = $('#nb-tax'); if (o) o.value = String(tax); });
  }
  function usdRes() {
    const el = $('#nb-ures'), U = N && N.usd; if (!el || !U) return;
    const r = fxUsd(), nz = (v) => (r ? `≈ ${v < -0.5 ? '−' : ''}NZ$${usdN(Math.abs(v) / r)}` : ''), ko = $('#nb-uamt-nz');
    if (ko) ko.textContent = uamt > 0 && r ? `≈ NZ$ ${usdN(uamt / r)} (1 NZD = ${r} USD, ECB 기준환율)` : '';
    if (!(uamt > 0)) { el.innerHTML = '<p class="hint">금액을 넣어 주세요.</p>'; return; }
    const L = usdYear(U.rows, uamt, TX().bank), can = L.filter((d) => d.can), cant = L.filter((d) => !d.can), mxv = Math.max(...can.map((d) => d.net), 1e-9);
    const name = (d) => `${d.bank} ${d.kind === 'td' ? '1년 외화 정기예금' : '외화통장'}`;
    const list = can.map((d, i) => {
      const sub = [pct(d.rate), d.st === 'srch' ? '검색 결과(확인 필요)' : '', d.below ? `USD ${usdN(d.min)} 미만이라 이자 없음` : d.minT && d.gross > 0 ? '최소 잔액 조건 확인 필요' : '', d.fee ? `수수료 USD ${usdN(d.fee)}/년` : d.waived ? '월 수수료 환급(잔액 조건 충족)' : '', d.gross > 0 ? `세금 USD ${usdN(d.tax)}` : ''].filter(Boolean).join(' · ');
      const w = d.net > 0 ? (d.net / mxv) * 100 : 0, neg = d.net < -0.5;
      return `<div class="nb-row r3"><span class="n">${i === 0 && d.net > 0 ? '🥇 ' : ''}${esc(name(d))}<small>${esc(sub)}</small></span><div class="nb-tr">${w ? `<i class="${d.st === 'srch' ? 'nb-hatch' : ''}" style="width:${w.toFixed(1)}%;background:${i === 0 ? 'var(--accent)' : 'color-mix(in srgb,var(--accent) 45%,transparent)'}"></i>` : ''}</div><span class="v"><b${neg ? ' class="down"' : ''}>${neg ? '−' : ''}USD ${usdN(Math.abs(d.net))}</b><small class="nb-unz">${nz(d.net)}</small></span></div>`;
    }).join('');
    const nzA = r ? uamt / r : null, b1 = BEST.td12 || {};
    el.innerHTML = `<div class="nb-grp">${list}</div>${cant.length ? `<p class="hint">${cant.map((d) => `${esc(name(d))}은 USD ${usdN(d.min)}부터라 이 금액으론 가입 못 해요.`).join(' ')}</p>` : ''}
      ${nzA && b1.value != null ? `<p class="hint">참고: 같은 돈(약 NZ$${usdN(nzA)})을 NZD 1년 정기예금 최고(${esc(b1.who)} ${pct(b1.value)})에 넣으면 세후 약 <b>NZ$${usdN((nzA * b1.value) / 100 * (1 - TX().bank / 100))}</b> — 환전 비용과 환율 변동은 빼고 계산했어요.</p>` : ''}`;
  }
  function usdTable(box, U) {
    const el = $('.nb-utbl', box); if (!el) return;
    const tdCell = (r) => (r.td ? `${UTERMS.map(([k, l]) => `${l} ${r.td[k] != null ? r.td[k].toFixed(2) : '–'}`).join(' · ')}${r.tdMin ? ` <small>(USD ${usdN(r.tdMin)}부터)</small>` : ''}` : `<small>${esc(r.tdT || '–')}</small>`);
    const note = (r) => (r.st === 'ok' ? `${r.asof || ''} 확인` : r.st === 'srch' ? [r.eff ? `${r.eff}부터` : '', r.hist || ''].filter(Boolean).join(' · ') : r.why || '');
    const trs = U.rows.map((r) => `<tr><td>${esc(r.bank)}</td><td class="r num">${r.call == null ? '–' : pct(r.call)}</td><td style="white-space:normal;min-width:190px"><small>${esc(uMemo(r) || '–')}</small></td><td style="white-space:normal;min-width:210px">${tdCell(r)}</td><td style="white-space:normal;min-width:170px">${uTag(r)} <small>${esc(note(r))}</small></td><td>${srcA(r.src)}</td></tr>`).join('');
    el.innerHTML = `<details class="vt"><summary>USD 외화예금 은행별 표 (${U.rows.length}) · 조건·출처</summary><div class="tbl"><table><thead><tr><th>은행</th><th class="r">외화통장</th><th>조건</th><th>외화 정기예금 (연 %)</th><th>근거</th><th>출처</th></tr></thead><tbody>${trs}</tbody></table></div></details>
      <ul class="pnotes">${(U.notes || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>${(U.nsrc || []).length ? `<p class="hint">관련 출처: ${srcA(U.nsrc)}</p>` : ''}`;
  }

  function notes() {
    const box = $('#nb-notes'); if (!box) return;
    // 지점·ATM 관련 주의는 '지점·ATM' 묶음에, 나머지는 'NZD 예금' 묶음에
    box.innerHTML = `<h2>읽을 때 주의</h2><ul class="pnotes">${N.notes.map((t) => `<li data-bg="${/OpenStreetMap|지점·ATM|사무소/.test(t) ? 'atm all' : 'nzd all'}">${esc(t)}</li>`).join('')}</ul>
      <details class="kb-src"><summary>출처 (${N.sources.length}) · ${esc(N.checked)} 확인</summary><ol>${N.sources.map((s) => `<li><a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.t)}</a></li>`).join('')}</ol></details>`;
  }

  // 은행 탭 '요약' 묶음의 카드 칸(NZD 예금 · 달러 · 지점·ATM)
  function cards() {
    const put = (id, h) => { const el = document.getElementById(id); if (el) el.innerHTML = h; };
    const t = (k) => BEST[k] || { value: null, who: '—', what: '' };
    put('bk-c-nzd', `1년 정기예금 최고 <b>${esc(t('td12').who)} ${pct(t('td12').value)}</b> · 조건 없는 수시입출금 최고 <b>${esc(t('call').who)} ${pct(t('call').value)}</b>`);
    const rows = (N.usd && N.usd.rows) || [], ok = rows.filter((r) => r.st === 'ok' && r.call > 0).sort((a, b) => b.call - a.call);
    const tdB = rows.filter((r) => r.td && r.td.d365 != null).sort((a, b) => b.td.d365 - a.td.d365)[0];
    put('bk-c-usd', [tdB ? `USD 1년 정기예금 <b>${esc(tdB.bank)} ${pct(tdB.td.d365)}</b>` : '', ok[0] ? `외화통장 <b>${esc(ok[0].bank)} ${pct(ok[0].call)}</b>${ok[0].min ? `(USD ${usdN(ok[0].min)} 이상)` : ''}` : ''].filter(Boolean).join(' · ') || 'USD 외화예금 자료 없음');
    const lowAcc = SC.filter((r) => r.total <= 3 && r.savings != null).sort((a, b) => b.savings - a.savings).slice(0, 2).map((r) => r.bank);
    put('bk-c-atm', `지점·ATM 최다 <b>${esc(t('access').who)} ${t('access').value ?? '–'}곳</b>${lowAcc.length ? ` · 금리 높은 ${esc(lowAcc.join('·'))}는 오클랜드 지점이 거의 없어요` : ''}`);
  }
  function render() {
    if (!N) return;
    ACC = access(N.loc); SC = score(N.td, N.sv, ACC); BEST = best(N.td, N.sv, ACC);
    hero(); rankView(); trade(); maps(); bars(); curve(); tables(); calc(); usd(); notes(); cards(); drawn = true;
    if (root.FXTax && BEST.td12) root.FXTax.hint({ rate: BEST.td12.value, who: BEST.td12.who });
  }
  if (root.addEventListener) root.addEventListener('fx:tax', () => { if (!drawn || !N || !N.td) return; res(); usdRes(); });   // USD 그래프 툴팁은 볼 때 세율을 다시 읽음
  // 은행 탭 묶음을 바꾸면: 숨어 있던 동안 그린(폭을 못 잰) 그래프만 다시 그림
  if (root.addEventListener) root.addEventListener('bank:sub', (e) => {
    if (!drawn || !N || !N.td || document.body.dataset.view !== 'bank') return;
    const s = e.detail;
    if (s === 'atm' || s === 'all') trade();
    if (s === 'nzd' || s === 'all') curve();
    if ((s === 'usd' || s === 'all') && N.usd) usd();
  });
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-nbt]'); if (t) { tradeKey = t.dataset.nbt; trade(); return; }
    const c = e.target.closest && e.target.closest('[data-nbc]'); if (c) { curveBank = c.dataset.nbc; curve(); return; }
    const m = e.target.closest && e.target.closest('[data-nbr]'); if (m) { rkMode = m.dataset.nbr; rankView(); return; }
    const q = e.target.closest && e.target.closest('[data-nbq]'); if (q) { rkTerm = q.dataset.nbq; rankView(); return; }
    const j = e.target.closest && e.target.closest('.nb-jump a'); if (j) { e.preventDefault(); document.querySelector(j.getAttribute('href'))?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });
  if (root.addEventListener) root.addEventListener('fx:data', () => { if (drawn && N && N.usd) usd(); });
  function load() {
    if (N || !$('#nb-hero')) return;
    N = {};
    fetch('data/nz-banks.json', { cache: 'no-cache' }).then((r) => r.json()).then((j) => { N = j; if (document.body.dataset.view === 'bank') render(); })
      .catch(() => { N = null; $('#nb-hero').innerHTML = '<p class="hint">은행 자료를 불러오지 못했어요.</p>'; });
  }
  // 은행 탭을 열 때 그림(화면 폭 필요 없음 — viewBox 기준이라 숨은 상태에서도 되지만 처음 열 때 한 번만)
  const obs = () => { if (document.body.dataset.view === 'bank') { load(); if (N && N.td && !drawn) render(); } };
  new MutationObserver(obs).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { load(); obs(); }); else { load(); obs(); }
})(typeof window !== 'undefined' ? window : globalThis);
