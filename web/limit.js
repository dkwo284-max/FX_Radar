// 해외송금 연간 한도 미터 · 이주 자금 점검 · 규정 감시 상태 — AI 없음.
// 규칙 숫자는 data/remit-rules.json, 송금 기록은 remit.js 와 같은 localStorage 'fx.remits'(이 기기에만).
// 아래 계산 함수(FXLimit.*)는 tests/limit.test.js 에서 node 로도 검사합니다.
(function (root) {
  'use strict';
  const DAY = 864e5;
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const addDays = (d, n) => iso(Date.parse(d) + n * DAY);
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

  /** date 이하 마지막 고시일의 인덱스 (KRW·USD 둘 다 있는 날) */
  function idxOn(s, date) {
    const ds = s.d; let lo = 0, hi = ds.length - 1, at = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (ds[m] <= date) { at = m; lo = m + 1; } else hi = m - 1; }
    while (at >= 0 && !(s.KRW[at] > 0 && s.USD[at] > 0)) at--;
    return at;
  }
  /** 그날 1달러의 원화 (= NZD/KRW ÷ NZD/USD) */
  function krwPerUsd(s, date) { const i = idxOn(s, date); return i < 0 ? null : s.KRW[i] / s.USD[i]; }

  /** 한도에 들어가는 미화 금액. 영수증 값(usd)이 있으면 그 값, 없으면 그날 ECB 환율로 추정 */
  function usdOf(x, s) {
    if (x.dir !== 'kr2nz') return { usd: 0, est: false };
    if (+x.usd > 0) return { usd: +x.usd, est: false };
    const k = krwPerUsd(s, x.d) || krwPerUsd(s, s.d[s.d.length - 1]);
    return { usd: k ? x.a / k : 0, est: true };
  }

  /** 기간: calendar = 올해 1/1~12/31, rolling = 오늘 포함 최근 365일 */
  function windowOf(today, mode) {
    if (mode === 'rolling') return { from: addDays(today, -364), to: today };
    const y = today.slice(0, 4); return { from: `${y}-01-01`, to: `${y}-12-31` };
  }

  function monthKeys(today, mode) {
    const y = +today.slice(0, 4), m = +today.slice(5, 7), out = [];
    if (mode === 'rolling') for (let k = 11; k >= 0; k--) { const d = new Date(Date.UTC(y, m - 1 - k, 1)); out.push(d.toISOString().slice(0, 7)); }
    else for (let k = 1; k <= 12; k++) out.push(`${y}-${String(k).padStart(2, '0')}`);
    return out;
  }

  /** 핵심 계산. log: [{d, dir, a, r, via?, doc?, usd?}] */
  function calc(log, s, rules, today, mode) {
    mode = mode === 'rolling' ? 'rolling' : 'calendar';
    const limit = rules.annual_usd, w = windowOf(today, mode);
    const inW = (x) => x.d >= w.from && x.d <= today;
    const rows = log.filter((x) => x.dir === 'kr2nz').map((x) => ({ ...x, ...usdOf(x, s), doc: x.doc || 'none' }));
    const cnt = rows.filter((x) => inW(x) && x.doc === 'none');
    const used = cnt.reduce((a, x) => a + x.usd, 0);
    const usedDoc = rows.filter((x) => inW(x) && x.doc !== 'none').reduce((a, x) => a + x.usd, 0);
    const emigTotal = rows.filter((x) => x.doc === 'emig').reduce((a, x) => a + x.usd, 0);
    const rem = Math.max(0, limit - used), pct = limit ? (used / limit) * 100 : 0;
    const months = monthKeys(today, mode).map((m) => ({
      m,
      used: cnt.filter((x) => x.d.slice(0, 7) === m).reduce((a, x) => a + x.usd, 0),
      doc: rows.filter((x) => inW(x) && x.doc !== 'none' && x.d.slice(0, 7) === m).reduce((a, x) => a + x.usd, 0),
    }));
    // 초기화: 달력 연도는 다음 1월 1일, 최근 12개월은 가장 오래된 기록이 365일 지나 빠지는 날
    let reset;
    if (mode === 'calendar') { const nx = `${+today.slice(0, 4) + 1}-01-01`; reset = { d: nx, days: days(today, nx), usd: used }; }
    else {
      const old = cnt.slice().sort((a, b) => a.d.localeCompare(b.d))[0];
      reset = old ? { d: addDays(old.d, 365), days: days(today, addDays(old.d, 365)), usd: cnt.filter((x) => x.d === old.d).reduce((a, x) => a + x.usd, 0) } : null;
    }
    // 지금 속도: 기간 시작(또는 첫 기록)부터 오늘까지 하루 평균
    const first = cnt.reduce((a, x) => (x.d < a ? x.d : a), today);
    const elapsed = Math.max(1, days(mode === 'calendar' ? w.from : first, today) + 1);
    const perDay = used / elapsed;
    let reach = null;
    if (used >= limit) reach = { d: today, done: true };
    else if (perDay > 0) {
      const d = addDays(today, Math.ceil((limit - used) / perDay));
      reach = { d, done: false, inPeriod: mode === 'rolling' || d <= w.to };
    }
    const k = krwPerUsd(s, today), nzd = (() => { const i = idxOn(s, today); return i < 0 ? null : s.USD[i]; })();
    return {
      mode, from: w.from, to: w.to, limit, used, usedDoc, rem, pct, months, reset, perDay, reach, emigTotal,
      est: cnt.filter((x) => x.est).length, n: cnt.length,
      krwPerUsd: k, remKRW: k ? rem * k : null, remNZD: nzd ? rem / nzd : null,
    };
  }

  /** 정기 계획(매달 원화)으로 남은 한도를 다 쓰는 달 */
  function planReach(monthlyKRW, st, today) {
    if (!(monthlyKRW > 0) || !st.krwPerUsd) return null;
    const perUsd = monthlyKRW / st.krwPerUsd, n = st.rem / perUsd;
    const y = +today.slice(0, 4), m = +today.slice(5, 7) - 1;
    const at = new Date(Date.UTC(y, m + Math.max(0, Math.ceil(n) - 1), 1)).toISOString().slice(0, 7);
    return { months: n, at, inPeriod: st.mode === 'rolling' || at <= st.to.slice(0, 7), perUsd };
  }

  /** 계획표(원화)를 남은 한도로 자르기. 달력 연도 기준이면 내년 예정분은 새 한도라 그대로 */
  function capSchedule(sched, st, today) {
    let left = st.remKRW == null ? Infinity : st.remKRW;
    return sched.map((x) => {
      if (st.mode === 'calendar' && x.d.slice(0, 4) !== today.slice(0, 4)) return { ...x, cut: 0 };
      const a = Math.max(0, Math.min(x.a, Math.floor(left / 10000) * 10000));
      left -= a; return { ...x, a, cut: x.a - a };
    });
  }

  /** 해외금융계좌: 월말 잔액(NZD) → 그 달 말일 환율로 원화, 기준 초과 여부와 신고 연도 */
  function faCheck(bal, s, thr) {
    const rows = bal.filter((b) => /^\d{4}-\d{2}$/.test(b.m) && +b.a >= 0).map((b) => {
      const y = +b.m.slice(0, 4), mo = +b.m.slice(5, 7), end = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
      const i = idxOn(s, end), r = i < 0 ? null : s.KRW[i];
      return { ...b, end, rate: r, krw: r ? b.a * r : null, over: r ? b.a * r > thr : false };
    }).sort((a, b) => b.m.localeCompare(a.m));
    const years = [...new Set(rows.filter((x) => x.over).map((x) => +x.m.slice(0, 4)))].sort();
    return { rows, due: years.map((y) => ({ year: y, file: `${y + 1}-06` })) };
  }

  const api = { idxOn, krwPerUsd, usdOf, windowOf, calc, planReach, capSchedule, faCheck };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.FXLimit = api;

  // ───────────── 화면 ─────────────
  const $ = (q) => document.querySelector(q);
  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch (e) { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 저장 불가 */ } window.FXSync?.saved(k); };   // 코드 연결 시 서버에도 저장
  const usd = (v) => `US$${Math.round(v).toLocaleString('en-US')}`;
  const nz = (v) => `NZ$${Math.round(v).toLocaleString('en-NZ')}`;
  const man = (v) => { const m = Math.round(v / 1e4); return m >= 1e4 ? `${Math.floor(m / 1e4)}억${m % 1e4 ? ` ${(m % 1e4).toLocaleString('ko-KR')}만` : ''} 원` : `${m.toLocaleString('ko-KR')}만 원`; };
  const kDay = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });   // 한도는 한국 날짜 기준
  const ym = (m) => `${+m.slice(5, 7)}월`;
  const MODE = 'fx.limitMode', FA = 'fx.faBal', ECAP = 'fx.emigCap';
  let D = null, R = null, W = null;

  function bars(st) {
    const top = Math.max(1, ...st.months.map((x) => x.used + x.doc));
    const cur = kDay().slice(0, 7);
    return `<div class="lm-bars" role="img" aria-label="월별 송금 미화 금액">${st.months.map((x) => {
      const h1 = (x.used / top) * 100, h2 = (x.doc / top) * 100, lab = x.used + x.doc;
      const tip = `${x.m.replace('-', '년 ')}월 · 한도 반영 ${usd(x.used)}${x.doc ? ` · 증빙(제외) ${usd(x.doc)}` : ''}`;
      return `<div class="lm-b${x.m === cur ? ' now' : ''}" tabindex="0" title="${esc(tip)}" aria-label="${esc(tip)}">
        <div class="col"><span class="v num">${lab ? (lab >= 1000 ? (lab / 1000).toFixed(lab >= 1e4 ? 0 : 1) + 'k' : Math.round(lab)) : ''}</span>${x.doc ? `<i class="doc" style="height:${h2}%"></i>` : ''}${x.used ? `<i class="cnt" style="height:${h1}%"></i>` : ''}</div>
        <small>${+x.m.slice(5, 7)}</small></div>`;
    }).join('')}</div>
    <div class="legend lm-leg"><span><i style="background:var(--accent)"></i>한도에 들어간 송금</span><span><i class="lm-hatch"></i>증빙 송금(한도 제외)</span></div>`;
  }

  function limitPanel() {
    const box = $('#lm-panel'); if (!box || !D || !R) return;
    const mode = load(MODE, R.period_default || 'calendar'), today = kDay();
    const st = calc(load('fx.remits', []), D.series, R, today, mode);
    const plan = load('fx.remitPlan', {});
    const pr = plan.dir === 'kr2nz' ? planReach(+plan.amt, st, today) : null;
    const full = st.used >= st.limit, warn = st.pct >= 80;
    api.st = st;
    store('fx.limitState', { asof: today, mode, pct: Math.round(st.pct * 10) / 10, used: Math.round(st.used), limit: st.limit, rem: Math.round(st.rem), to: st.to });
    const paceLine = !st.n ? '' : st.reach?.done ? '' : st.reach
      ? (st.reach.inPeriod ? `지금 속도(하루 평균 ${usd(st.perDay)})면 <b>${st.reach.d.slice(0, 4)}년 ${ym(st.reach.d)}</b>에 한도에 닿아요.` : `지금 속도면 올해 안에는 한도에 닿지 않아요 (하루 평균 ${usd(st.perDay)}).`) : '';
    const planLine = pr ? (pr.inPeriod ? `정기 계획(매달 ${man(plan.amt)} ≈ ${usd(pr.perUsd)})대로면 <b>${pr.at.slice(0, 4)}년 ${ym(pr.at)}</b>에 남은 한도를 다 써요.` : `정기 계획(매달 ${man(plan.amt)})대로면 올해 남은 한도 안에 들어가요.`) : '';
    const resetLine = st.mode === 'calendar'
      ? `${st.reset.d.slice(0, 4)}년 1월 1일 초기화까지 <b>D-${st.reset.days}</b>`
      : st.reset ? `${st.reset.d.slice(5).replace('-', '/')}에 ${usd(st.reset.usd)}가 기간 밖으로 빠져 다시 쓸 수 있어요 (D-${st.reset.days})` : '최근 12개월 기록이 없어요';
    box.innerHTML = `<div class="lm-top"><h2>연간 송금 한도 <span class="hint">증빙 없는 송금 · 전 금융권 합산</span></h2>
      <div class="seg" role="group" aria-label="한도 기간"><button type="button" data-lmmode="calendar" aria-pressed="${mode === 'calendar'}">1월 1일 기준</button><button type="button" data-lmmode="rolling" aria-pressed="${mode === 'rolling'}">최근 12개월</button></div></div>
      <div class="lm-hero"><span class="hint">${mode === 'calendar' ? `${today.slice(0, 4)}년` : '최근 12개월'} 남은 한도</span>
        <b class="num ${full ? 'down' : ''}">${usd(st.rem)}</b>
        <span>${st.remKRW == null ? '' : `지금 환율로 약 <b>${nz(st.remNZD)}</b> · <b>${man(st.remKRW)}</b> 더 보낼 수 있어요`}</span></div>
      <div class="lm-meter ${full ? 'full' : warn ? 'warn' : ''}" role="meter" aria-valuemin="0" aria-valuemax="${st.limit}" aria-valuenow="${Math.round(st.used)}" aria-label="한도 사용률"><i style="width:${Math.min(100, st.pct)}%"></i><em style="left:80%" title="80%"></em></div>
      <div class="lm-sub hint"><span>사용 ${usd(st.used)} / ${usd(st.limit)} (${st.pct.toFixed(1)}%)${st.est ? ` · ${st.est}건은 ECB 환율로 추정` : ''}${st.usedDoc ? ` · 증빙 송금 ${usd(st.usedDoc)}는 제외` : ''}</span><span>${resetLine}</span></div>
      ${full ? `<div class="rm-card bad"><b>한도를 다 썼어요</b><span>${esc(R.after_limit_note)}</span></div>` : warn ? `<div class="rm-card bad"><b>한도의 ${Math.round(st.pct)}%를 썼어요</b><span>남은 ${usd(st.rem)}를 넘기면 이후는 건당 ${usd(R.after_limit_per_tx_usd)} 이내이거나, 서류로 확인받는 송금·해외예금 신고를 거친 송금만 가능해요.</span></div>` : ''}
      ${paceLine || planLine ? `<p class="lm-pace">${[paceLine, planLine].filter(Boolean).join('<br>')}</p>` : ''}
      ${st.n || st.usedDoc ? bars(st) : `<p class="hint">'기록' 탭의 '내 송금 성적표'에 한국 → 뉴질랜드 송금(KRW → NZD)을 넣으면 여기서 올해 쓴 금액과 남은 한도를 계산해요. 송금 영수증의 미화 금액을 넣으면 더 정확해요.</p>`}
      <p class="hint">${esc(R.period_note)} ${esc(R.notify_note)} 기록은 이 기기에만 저장돼요. 한도 80%·100%에 닿으면 같은 기기에서 연 My Hub '내 알림'에 떠요.</p>
      ${(R.faq || []).length ? `<div class="lm-faq"><b>자주 묻는 질문</b>${R.faq.map((f) => `<details><summary>Q. ${esc(f.q)}</summary><p>${esc(f.a)} <span class="hint">(${esc(f.refs)})</span></p><ul>${(f.points || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>`).join('')}</div>` : ''}
      <div id="lm-watch"></div>
      <details class="lm-det"><summary>📜 규정 원문 확인 ${(R.verified || []).length}가지 · ⚠️ 확인 필요 ${R.unverified.length}가지 · 확인일 ${esc(R.checked)}</summary>
        <p class="hint">기준: ${esc(R.basis || '')}</p>
        <ul class="lm-ok">${(R.verified || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        <b class="lm-q">확인 필요</b><ul>${R.unverified.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        <p class="hint">${esc(R.annual_scope)} · 한도 미화 ${R.annual_usd.toLocaleString('en-US')}달러 (${esc(R.effective)}부터)</p>
        <ul class="lm-src">${[...(R.links || []), ...(R.sources || [])].map((x) => `<li><a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t)}</a></li>`).join('')}</ul></details>`;
    watchCard();
  }

  function watchCard() {
    const el = $('#lm-watch'); if (!el) return;
    if (!W?.current) { el.innerHTML = W ? `<p class="hint">규정 감시: 아직 확인 전이에요.</p>` : ''; return; }
    const c = W.current, last = (W.history || [])[0], today = kDay();
    const reviewed = W.reviewed_no && W.reviewed_no === c.no;   // 이 판의 한도 조항을 사람이 원문으로 확인함
    const recentEff = !reviewed && c.eff && days(c.eff, today) <= 60, recentChg = !reviewed && last && days(last.detected, today) <= 60;
    el.innerHTML = `<div class="rm-card ${recentChg || recentEff ? 'bad' : ''}"><b>규정 감시 · ${esc(W.name || '외국환거래규정')} ${esc(c.issuer || '')}고시 제${esc(c.no)}호 (시행 ${esc(c.eff)})</b>
      <span>${recentChg ? `${esc(last.detected)}에 바뀐 걸 감지했어요 (제${esc(last.from?.no)}호 → 제${esc(last.to?.no)}호). 위 한도 숫자가 그대로인지 원문을 확인해 주세요.` : recentEff ? `최근(${esc(c.eff)})에 개정됐어요. 무증빙 한도 조항이 바뀌었는지는 <b>확인 필요</b>예요.` : reviewed ? `이 판의 무증빙 한도 조항(제4-3조·제7-2조)은 원문으로 확인했어요 (${esc(W.reviewed_on || '')}).` : '최근 60일 동안 바뀐 게 없어요.'}
      마지막 확인 ${esc(W.checked || '—')}${W.error ? ` · 최근 확인 실패(${esc(W.fails || 1)}회)` : ''} · <a href="${esc(W.url)}" target="_blank" rel="noopener">원문 보기</a></span></div>`;
  }

  function migPanel() {
    const box = $('#mg-panel'); if (!box || !D || !R) return;
    const st = calc(load('fx.remits', []), D.series, R, kDay(), 'calendar');
    const fa = faCheck(load(FA, []), D.series, R.fa_report_krw);
    const cap = +load(ECAP, 0) || 0, ep = cap ? Math.min(100, (st.emigTotal / cap) * 100) : 0, over = cap && st.emigTotal > cap;
    const lastM = new Date(Date.UTC(+kDay().slice(0, 4), +kDay().slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
    box.innerHTML = `<h2>이주 자금 점검 <span class="hint">이 기기에만 저장</span></h2>
      <div class="rm-card ${over ? 'bad' : ''}"><b>해외이주비 트랙 · 누계 ${usd(st.emigTotal)}${cap ? ` / 자금출처확인서 ${usd(cap)}` : ''}</b>
        <span>${esc(R.emig_note)}</span>
        <span>${esc(R.emig_pre_note)}</span>
        ${cap ? `<div class="lm-meter sm ${over ? 'full' : ''}" aria-hidden="true"><i style="width:${ep}%"></i></div>
        <span>${over ? `<b>자금출처확인서 금액을 ${usd(st.emigTotal - cap)} 넘었어요 → 확인서를 다시 받아야 해요.</b>` : `확인서 범위에서 ${usd(cap - st.emigTotal)} 남았어요.`}</span>` : ''}
        <span>송금 성적표에서 증빙을 '해외이주비'로 고른 기록만 더해요. 받은 자금출처확인서 금액(미화)을 넣으면 남은 범위를 보여 줘요.</span>
        <div class="calc rm-form"><label>자금출처확인서 금액 (USD)<input id="em-cap" type="text" inputmode="decimal" value="${cap ? Math.round(cap).toLocaleString('en-US') : ''}" placeholder="예: 300,000" data-num></label></div></div>
      <div class="rm-card"><b>본인 명의 뉴질랜드 계좌로 보낼 때 (해외예금)</b><span>${esc(R.deposit_note)}</span></div>
      <div class="rm-card ${fa.due.length ? 'bad' : ''}"><b>해외금융계좌 신고 점검 · 기준 ${man(R.fa_report_krw)}</b>
        <span>${esc(R.fa_note)} 뉴질랜드 계좌 잔액 합계를 달마다 넣으면 그 달 말일 ECB 환율로 원화로 바꿔 봐요. 다른 통화 계좌는 NZD로 바꿔 더해 넣어 주세요.</span>
        ${fa.due.length ? `<span><b>${fa.due.map((x) => `${x.year}년 중 5억 원을 넘은 달이 있어요 → ${x.file.slice(0, 4)}년 6월 신고 대상일 수 있어요`).join(' · ')}</b> (실제 판정은 국세청 고시 환율·거주자 여부로 — 세무사 확인 권장)</span>` : ''}</div>
      <div class="calc rm-form">
        <label>월<input id="fa-m" type="month" value="${lastM}"></label>
        <label>그 달 말일 잔액 합계 (NZD)<input id="fa-a" type="text" inputmode="decimal" placeholder="예: 250,000" data-num></label>
      </div>
      <div><button type="button" id="fa-add">월말 잔액 저장</button> <span class="hint" id="fa-msg"></span></div>
      ${fa.rows.length ? `<div class="tbl"><table><thead><tr><th>월</th><th class="r">잔액 (NZD)</th><th class="r">말일 환율</th><th class="r">원화 환산 · 5억 원</th><th></th></tr></thead><tbody>${fa.rows.map((x, i) => `<tr><td>${esc(x.m)}</td><td class="r num">${nz(x.a)}</td><td class="r num">${x.rate ? x.rate.toFixed(2) : '—'}</td><td class="r num">${x.krw == null ? '<span class="hint">환율 없음</span>' : `${man(x.krw)} ${x.over ? '<b class="down">⚠ 넘음</b>' : '<span class="up">✓</span>'}`}</td><td><button type="button" data-fadel="${esc(x.m)}" aria-label="${esc(x.m)} 잔액 지우기">✕</button></td></tr>`).join('')}</tbody></table></div>` : ''}
      <p class="hint">환율 자료는 최근 2년치만 있어요. 한 달에 한 번만 저장되고 같은 달을 다시 저장하면 바꿔 써요.</p>`;
  }

  function renderAll() { limitPanel(); migPanel(); root.dispatchEvent(new Event('fx:limit')); }
  document.addEventListener('click', (e) => {
    const m = e.target.closest('[data-lmmode]');
    if (m) { store(MODE, m.dataset.lmmode); renderAll(); return; }
    if (e.target.id === 'fa-add') {
      const mo = $('#fa-m').value, a = parseFloat(String($('#fa-a').value).replace(/[^\d.]/g, ''));
      if (!/^\d{4}-\d{2}$/.test(mo) || !(a >= 0)) { $('#fa-msg').textContent = '월과 잔액을 확인해 주세요'; return; }
      store(FA, [...load(FA, []).filter((x) => x.m !== mo), { m: mo, a }]); migPanel(); return;
    }
    const del = e.target.closest('[data-fadel]');
    if (del) { store(FA, load(FA, []).filter((x) => x.m !== del.dataset.fadel)); migPanel(); }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id !== 'em-cap') return;
    store(ECAP, parseFloat(String(e.target.value).replace(/[^\d.]/g, '')) || 0); migPanel();
  });
  window.addEventListener('fx:remits', renderAll);
  window.addEventListener('fx:sync', () => { if (D && R) renderAll(); });

  function mount(d) {
    D = d; if (!D?.series?.USD) return;
    if (!$('#lm-panel')) {
      const first = document.querySelector('[data-tab="send"]'), lg = $('#lg-panel');
      const a = document.createElement('section'); a.className = 'panel'; a.dataset.tab = 'send'; a.id = 'lm-panel'; a.setAttribute('aria-label', '연간 송금 한도');
      const b = document.createElement('section'); b.className = 'panel'; b.dataset.tab = 'log'; b.id = 'mg-panel'; b.setAttribute('aria-label', '이주 자금 점검');
      const how = $('#how-panel'); if (how) how.after(a); else first?.parentNode.insertBefore(a, first);   // 한도는 '어떻게 나눠 보낼까' 다음
      lg?.parentNode.insertBefore(b, lg);
    }
    const get = (u) => fetch(u, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    Promise.all([R ? R : get('data/remit-rules.json'), W ? W : get('data/rules-watch.json')]).then(([r, w]) => { R = r; W = w; renderAll(); });
  }
  if (root.__FX) mount(root.__FX);
  root.addEventListener('fx:data', (e) => mount(e.detail));
})(typeof window !== 'undefined' ? window : globalThis);
