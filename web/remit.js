// 내 송금 성적표 · 정기 송금 분할 계획 — AI 없음. 기록·계획은 이 기기(localStorage)에만 저장.
// 시장 환율은 fx.json 의 ECB 기준환율(series.KRW = NZD 1 의 원화). 실제 은행·업체 환율은 마진이 있어 보통 시장보다 불리합니다.
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const f2 = (v) => Number(v).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const won = (v) => `${Math.round(v).toLocaleString('ko-KR')}원`;
  const LOG = 'fx.remits', PLAN = 'fx.remitPlan';
  const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Pacific/Auckland' });
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch (e) { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 저장 불가 */ } window.FXSync?.saved(k); };   // 코드 연결 시 서버에도 저장
  let D = null;

  /** 그날(없으면 직전 고시일) 시장 환율 */
  function mkt(date) {
    const s = D.series, ds = s.d;
    let lo = 0, hi = ds.length - 1, at = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (ds[m] <= date) { at = m; lo = m + 1; } else hi = m - 1; }
    return at < 0 ? null : s.KRW[at];
  }
  /** 그날 기준 지난 1년 범위에서의 위치(0=최저, 100=최고) */
  function pos1y(date, rate) {
    const s = D.series, from = new Date(Date.parse(date) - 365 * 864e5).toISOString().slice(0, 10);
    const xs = s.KRW.filter((_, i) => s.d[i] > from && s.d[i] <= date);
    if (xs.length < 20) return null;
    const lo = Math.min(...xs), hi = Math.max(...xs);
    return hi > lo ? Math.max(0, Math.min(100, ((rate - lo) / (hi - lo)) * 100)) : 50;
  }
  function avgMkt(from, to) {
    const s = D.series, xs = s.KRW.filter((_, i) => s.d[i] >= from && s.d[i] <= to);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  }

  // ── 1) 내 송금 성적표 ──
  function report() {
    const box = $('#rm-panel'); if (!box) return;
    const L = load(LOG, []).sort((a, b) => b.d.localeCompare(a.d));
    const rows = L.map((x, i) => {
      const m = mkt(x.d), p = pos1y(x.d, x.r), good = x.dir === 'nz2kr' ? x.r >= (m || 0) : x.r <= (m || Infinity);
      const gap = m ? ((x.r - m) / m) * 100 * (x.dir === 'nz2kr' ? 1 : -1) : null;   // +면 나에게 유리
      return `<tr><td>${esc(x.d.slice(2))}</td><td>${x.dir === 'nz2kr' ? '🇳🇿→🇰🇷' : '🇰🇷→🇳🇿'}</td><td class="r num">${x.dir === 'nz2kr' ? 'NZ$' + Math.round(x.a).toLocaleString('en-NZ') : won(x.a)}</td><td class="r num">${limCell(x)}</td>
        <td class="r num">${f2(x.r)}</td><td class="r num">${m ? f2(m) : '—'}</td><td class="r num ${gap == null ? '' : good ? 'up' : 'down'}">${gap == null ? '—' : (gap >= 0 ? '+' : '') + gap.toFixed(2) + '%'}</td>
        <td class="r num">${p == null ? '—' : Math.round(p) + '%'}</td><td><button type="button" data-rmdel="${i}" aria-label="기록 지우기">✕</button></td></tr>`;
    });
    const sum = ['nz2kr', 'kr2nz'].map((dir) => {
      const xs = L.filter((x) => x.dir === dir);
      if (!xs.length) return '';
      // 가중 평균: 받은 금액 기준 (NZD→KRW 는 NZD 금액 가중, KRW→NZD 는 받은 NZD 가중 = 원화/환율)
      const w = xs.map((x) => (dir === 'nz2kr' ? x.a : x.a / x.r));
      const my = xs.reduce((s, x, i) => s + x.r * w[i], 0) / w.reduce((a, b) => a + b, 0);
      const from = xs[xs.length - 1].d, mk = avgMkt(from, today());
      const ps = xs.map((x) => pos1y(x.d, x.r)).filter((v) => v != null), pav = ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : null;
      const better = mk == null ? null : dir === 'nz2kr' ? my >= mk : my <= mk;
      const diff = mk ? Math.abs(((my - mk) / mk) * 100).toFixed(2) : null;
      return `<div class="rm-card ${better == null ? '' : better ? 'good' : 'bad'}"><b>${dir === 'nz2kr' ? '🇳🇿→🇰🇷 한국으로' : '🇰🇷→🇳🇿 뉴질랜드로'} ${xs.length}회</b>
        <span>내 평균 ${f2(my)}원 · 같은 기간(${esc(from.slice(2))}~) 시장 평균 ${mk ? f2(mk) : '—'}원</span>
        <span>${better == null ? '' : better ? `시장 평균보다 ${diff}% 유리하게 보냈어요` : `시장 평균보다 ${diff}% 불리 (은행·업체 마진 포함)`}${pav == null ? '' : ` · 보낸 날의 1년 중 위치 평균 ${Math.round(pav)}% ${dir === 'nz2kr' ? '(높을수록 좋음)' : '(낮을수록 좋음)'}`}</span></div>`;
    }).join('');
    box.innerHTML = `<h2>내 송금 성적표 <span class="hint">이 기기에만 저장</span></h2>
      <div class="calc rm-form">
        <label>날짜<input id="rm-d" type="date" value="${today()}"></label>
        <label>방향<select id="rm-dir"><option value="kr2nz">KRW → NZD</option><option value="nz2kr">NZD → KRW</option></select></label>
        <label>보낸 금액 (보내는 통화)<input id="rm-a" type="text" inputmode="decimal" placeholder="예: 3,000,000" data-num></label>
        <label>실제 적용 환율 (NZD 1 = 원)<input id="rm-r" type="number" step="0.01" inputmode="decimal" placeholder="예: 812.5"></label>
      </div>
      <div class="calc rm-form" id="rm-kr">
        <label>경로<select id="rm-via"><option value="bank">은행</option><option value="mto">소액송금업체·핀테크</option></select></label>
        <label>증빙<select id="rm-doc"><option value="none">무증빙 (한도에 포함)</option><option value="doc">증빙 있음 — 유학비 등 (제외)</option><option value="emig">해외이주비 (제외·이주비 누계)</option></select></label>
        <label>영수증의 미화 금액 (선택)<input id="rm-usd" type="text" inputmode="decimal" placeholder="비우면 ECB 환율로 추정" data-num></label>
      </div>
      <div><button type="button" id="rm-add">기록 추가</button> <span class="hint" id="rm-msg"></span></div>
      ${sum || '<p class="hint">보낸 날짜·금액·실제 환율을 넣으면, 같은 기간 시장 평균(ECB 기준환율)보다 잘 보냈는지와 보낸 날이 1년 중 어디쯤이었는지 계산해 줘요.</p>'}
      ${rows.length ? `<div class="tbl"><table><thead><tr><th>날짜</th><th>방향</th><th class="r">금액</th><th class="r">한도 반영</th><th class="r">내 환율</th><th class="r">그날 시장</th><th class="r">차이</th><th class="r">1년 위치</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table></div>` : ''}
      <p class="hint">시장 환율은 ECB 기준환율이라 은행·송금 업체 환율은 마진만큼 불리한 게 보통이에요. '차이' + 는 나에게 유리했다는 뜻이에요.</p>`;
  }

  /** 연간 한도 반영 칸: 무증빙은 미화 금액(추정 표시), 증빙·이주비는 제외 */
  function limCell(x) {
    if (x.dir !== 'kr2nz') return '—';
    if (x.doc === 'doc') return '<span class="hint">제외(증빙)</span>';
    if (x.doc === 'emig') return '<span class="hint">제외(이주비)</span>';
    const u = window.FXLimit?.usdOf(x, D.series);
    return u ? `US$${Math.round(u.usd).toLocaleString('en-US')}${u.est ? '<small class="hint"> 추정</small>' : ''}` : '—';
  }
  const changed = () => window.dispatchEvent(new Event('fx:remits'));

  // ── 2) 정기 송금 분할 계획 ──
  function plan() {
    const box = $('#rp-panel'); if (!box) return;
    const lean = D.downside?.pairs?.NZD?.lean;
    let prof = {}; try { prof = JSON.parse(localStorage.getItem('hub.profile') || '{}') || {}; } catch (e) { /* 무시 */ }
    const P = load(PLAN, { amt: prof.remit || 0, dir: 'kr2nz', day: 25 });
    const amt = +P.amt || 0, dir = P.dir, last = D.pairs.KRW.last;
    const p1 = lean?.['1개월']?.p_up, p3 = lean?.['3개월']?.p_up;
    const pos = pos1y(D.pairs.KRW.date, last);
    // NZD/KRW 가 오를 확률: KRW→NZD(원화로 NZD 사기)는 오르면 불리 → 오를 확률이 높으면 이번 달에 더, NZD→KRW 는 반대
    const upBad = dir === 'kr2nz';
    const lean1 = p1 == null ? 0 : (p1 - 50) / 50 * (upBad ? 1 : -1);   // +: 지금 더 보내는 쪽
    const posAdj = pos == null ? 0 : ((upBad ? 50 - pos : pos - 50) / 50) * 0.5;   // 1년 중 유리한 구간이면 +
    const tilt = Math.max(-0.5, Math.min(0.5, lean1 * 0.6 + posAdj));
    const shares = [1 + tilt, 1, 1 - tilt];   // 3개월(이번 달 몫+다음 두 달) 중 이번 달 비중 조정, 합계는 3배 그대로
    const now = new Date(), mon = (k) => { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + k, Math.min(28, P.day || 25))); return d.toISOString().slice(0, 10); };
    let sched = shares.map((s, k) => ({ d: mon(k), a: Math.round(amt * s / 10000) * 10000, cut: 0 }));
    // 원화로 보내는 계획은 남은 연간 한도(미화 → 지금 환율 원화)를 넘지 않게 자름. 달력 연도 기준이면 내년 몫은 새 한도
    const LS = window.FXLimit?.st;
    if (dir === 'kr2nz' && LS) sched = window.FXLimit.capSchedule(sched, LS, new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }));
    const cutSum = sched.reduce((a, x) => a + x.cut, 0);
    // 추세 차트(전망 탭)에 예정일을 표시하도록 알림
    window.FXPlanSched = amt ? { dir, sched: sched.filter((x) => x.a > 0).map((x) => ({ d: x.d, a: x.a })) } : null;
    window.dispatchEvent(new Event('fx:plan'));
    const why = [p1 == null ? '' : `1개월 뒤 NZD/KRW 가 지금보다 높을 확률 ${p1}%${p3 != null ? `(3개월 ${p3}%)` : ''}`, pos == null ? '' : `지금 환율은 1년 중 ${Math.round(pos)}% 위치`].filter(Boolean).join(' · ');
    const verdict = Math.abs(tilt) < 0.1 ? '균등하게 나눠 보내기' : tilt > 0 ? `이번 달에 ${Math.round(tilt * 100)}% 더 보내기 (앞당기기)` : `이번 달은 ${Math.round(-tilt * 100)}% 덜 보내고 뒤로 미루기`;
    box.innerHTML = `<h2>정기 송금 분할 계획 <span class="hint">3개월 단위</span></h2>
      <div class="calc">
        <label>방향<select id="rp-dir"><option value="kr2nz"${dir === 'kr2nz' ? ' selected' : ''}>KRW → NZD (원화로 보냄)</option><option value="nz2kr"${dir === 'nz2kr' ? ' selected' : ''}>NZD → KRW (NZD로 보냄)</option></select></label>
        <label>매달 보낼 금액 (${dir === 'kr2nz' ? '원' : 'NZD'})<input id="rp-amt" type="text" inputmode="decimal" value="${amt ? amt.toLocaleString('ko-KR') : ''}" placeholder="${dir === 'kr2nz' ? '예: 3,000,000' : '예: 2,000'}" data-num></label>
        <label>매달 보내는 날<input id="rp-day" type="number" min="1" max="28" value="${P.day || 25}" inputmode="numeric"></label>
      </div>
      ${amt ? `<div class="rm-card ${Math.abs(tilt) < 0.1 ? '' : 'good'}"><b>제안: ${verdict}</b><span>${esc(why)}</span></div>
      <div class="tbl"><table><thead><tr><th>예정일</th><th class="r">금액</th><th class="r">지금 환율로 받는 돈(추정)</th></tr></thead><tbody>${sched.map((x) => `<tr><td>${esc(x.d)}</td><td class="r num">${dir === 'kr2nz' ? won(x.a) : 'NZ$' + x.a.toLocaleString('en-NZ')}${x.cut ? `<small class="down"> (한도로 −${won(x.cut)})</small>` : ''}</td><td class="r num">${dir === 'kr2nz' ? 'NZ$' + Math.round(x.a / last).toLocaleString('en-NZ') : won(x.a * last)}</td></tr>`).join('')}</tbody></table></div>
      ${cutSum ? `<div class="rm-card bad"><b>연간 한도 때문에 ${won(cutSum)}을 뺐어요</b><span>남은 무증빙 한도 US$${Math.round(LS.rem).toLocaleString('en-US')}(지금 환율 ${won(LS.remKRW)}) 안으로 맞췄어요. 뺀 금액은 ${LS.mode === 'calendar' ? '1월 1일 이후로 미루거나' : '기간이 지나 한도가 풀린 뒤 보내거나'} 증빙 송금(유학비·해외이주비 등)으로 보내야 해요.</span></div>` : ''}
      <p class="hint">예정일이 되면 My Hub '내 알림'에 떠요(이 기기). 3개월 합계는 그대로 두고 이번 달 몫만 확률·1년 중 위치에 따라 ±50% 안에서 조정해요. 확률은 '전망' 탭의 과거 패턴 기반 추정치로 맞는다는 보장이 없어요 — 참고용이에요.</p>`
      : `<p class="hint">매달 보낼 금액을 넣으면 '전망' 탭의 오를·내릴 확률과 1년 중 위치로 이번 달 몫을 앞당길지 미룰지 3개월 계획을 짜 줘요. My Hub 프로필의 '매달 송금 계획'이 있으면 자동으로 채워요.</p>`}`;
    store(PLAN, { ...P, amt, dir, next: amt ? sched.find((x) => x.d >= today())?.d || sched[1].d : '', nextAmt: amt ? (sched.find((x) => x.d >= today()) || sched[1]).a : 0, verdict: amt ? verdict : '' });
  }

  const num = (v) => parseFloat(String(v || '').replace(/[^\d.]/g, '')) || 0;
  document.addEventListener('click', (e) => {
    if (e.target.id === 'rm-add') {
      const x = { d: $('#rm-d').value, dir: $('#rm-dir').value, a: num($('#rm-a').value), r: parseFloat($('#rm-r').value) };
      if (x.dir === 'kr2nz') { x.via = $('#rm-via').value; x.doc = $('#rm-doc').value; const u = num($('#rm-usd').value); if (u > 0) x.usd = u; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(x.d) || !(x.a > 0) || !(x.r > 100 && x.r < 3000)) { $('#rm-msg').textContent = '날짜·금액·환율(100~3000)을 확인해 주세요'; return; }
      store(LOG, [...load(LOG, []), x]); report(); changed(); return;
    }
    const del = e.target.closest('[data-rmdel]');
    if (del) { const L = load(LOG, []).sort((a, b) => b.d.localeCompare(a.d)); L.splice(+del.dataset.rmdel, 1); store(LOG, L); report(); changed(); }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'rm-dir') { const k = $('#rm-kr'); if (k) k.hidden = e.target.value !== 'kr2nz'; return; }
    if (!['rp-dir', 'rp-amt', 'rp-day'].includes(e.target.id)) return;
    const P = load(PLAN, {});
    if (e.target.id === 'rp-dir') { P.dir = e.target.value; P.amt = 0; }
    if (e.target.id === 'rp-amt') P.amt = num(e.target.value);
    if (e.target.id === 'rp-day') P.day = Math.max(1, Math.min(28, +e.target.value || 25));
    store(PLAN, P); plan(); changed();
  });
  window.addEventListener('fx:limit', () => { if (D) plan(); });
  window.addEventListener('fx:sync', () => { if (D) { report(); plan(); } });   // 코드 바꿈·서버에서 받아옴

  function mount(d) {
    D = d;
    if (!D?.series?.KRW) return;
    if (!$('#rp-panel')) {
      const sp = $('#planner'), lg = $('#lg-panel');
      const a = document.createElement('section'); a.className = 'panel'; a.dataset.tab = 'send'; a.id = 'rp-panel'; a.setAttribute('aria-label', '정기 송금 분할 계획');
      const b = document.createElement('section'); b.className = 'panel'; b.dataset.tab = 'log'; b.id = 'rm-panel'; b.setAttribute('aria-label', '내 송금 성적표');
      sp?.parentNode.insertBefore(a, sp); lg?.parentNode.insertBefore(b, lg);
    }
    report(); plan();
  }
  if (window.__FX) mount(window.__FX);
  window.addEventListener('fx:data', (e) => mount(e.detail));
})();
