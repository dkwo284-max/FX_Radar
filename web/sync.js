// 사람별 송금 관리 코드 — English Trainer·NZ Drive 와 같은 방식(코드별 저장, 서버에는 코드의 해시만 키로 남음).
// 코드를 넣으면 보내는 방향·금액·송금 기록·매달 계획·월말 잔액·이주비 확인서·목표 환율이 그 코드에 묶여 기기 사이에 이어지고,
// 같은 기기를 여러 사람이 써도 코드를 바꾸면 각자 기록만 보입니다. 코드가 없으면 예전처럼 이 기기에만 저장.
(function () {
  'use strict';
  const ET = 'https://english-trainer.gundog0109.workers.dev';
  const KEYS = ['fx.remits', 'fx.remitPlan', 'fx.faBal', 'fx.emigCap', 'fx.limitMode', 'fx.targets', 'fx.send'];
  const DERIVED = ['fx.limitState'];   // 화면이 계산해 두는 값(허브 알림용) — 사람 바꿀 때 같이 지움
  const CODE = 'fx.code', LTS = 'fx.localTs';
  const CODE_RE = /^[A-Za-z0-9가-힣_-]{4,24}$/;
  const $ = (q) => document.querySelector(q);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ls = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* 저장 불가 */ } } };
  const code = () => ls.get(CODE) || '';
  const mask = (c) => c.slice(0, 2) + '•'.repeat(Math.max(0, c.length - 2));
  let status = '', pushT = null, applying = false;

  function snapshot() {
    const st = { v: 1 };
    for (const k of KEYS) { const raw = ls.get(k); if (raw != null) try { st[k.slice(3)] = JSON.parse(raw); } catch (e) { /* 깨진 값 무시 */ } }
    return st;
  }
  function apply(st) {
    applying = true;
    for (const k of [...KEYS, ...DERIVED]) ls.set(k, null);
    for (const k of KEYS) { const v = st?.[k.slice(3)]; if (v != null) ls.set(k, JSON.stringify(v)); }
    applying = false;
    lastSent = JSON.stringify(snapshot());   // 방금 받은 상태는 다시 올리지 않음
    window.dispatchEvent(new Event('fx:sync'));
  }
  /** 이 기기에 실제로 넣은 기록이 있나 (화면이 저장하는 빈 기본값은 제외) */
  function hasLocal() {
    const s = snapshot();
    return !!((s.remits || []).length || (s.faBal || []).length || +s.emigCap > 0 || +s.remitPlan?.amt > 0 || s.targets?.up || s.targets?.dn);
  }
  let lastSent = '';
  /** 같은 사람 기록 두 벌 합치기: 송금·잔액은 합집합, 나머지는 a(이 기기) 우선 */
  function merge(a, b) {
    const out = { ...b, ...a, v: 1 };
    const seen = new Set();
    out.remits = [...(a.remits || []), ...(b.remits || [])].filter((x) => { const k = `${x.d}|${x.dir}|${x.a}|${x.r}|${x.usd || ''}`; if (seen.has(k)) return false; seen.add(k); return true; });
    const fa = new Map((b.faBal || []).map((x) => [x.m, x])); for (const x of a.faBal || []) fa.set(x.m, x); out.faBal = [...fa.values()];
    delete out._saved; return out;
  }

  async function call(method, body, c = code()) {
    const r = await fetch(`${ET}/api/appstate?app=fxradar`, { method, headers: { 'x-code': c, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 429 ? '잠시 뒤 다시 (요청이 많아요)' : d.error || `서버 ${r.status}`);
    return d;
  }
  const hhmm = () => new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  function setStatus(t) { status = t; const el = $('#who-st'); if (el) el.textContent = t; badge(); }
  async function push() {
    clearTimeout(pushT); pushT = null;
    if (!code()) return;
    const body = snapshot();
    const d = await call('PUT', body);
    lastSent = JSON.stringify(body);
    ls.set(LTS, String(Date.parse(d.saved) || Date.now()));
    setStatus('☁️ 저장됨 ' + hhmm());
  }
  function schedule() {
    if (!code() || applying) return;
    if (JSON.stringify(snapshot()) === lastSent) return;   // 바뀐 게 없으면 올리지 않음
    ls.set(LTS, String(Date.now() + 1)); clearTimeout(pushT); setStatus('☁️ 저장 대기…'); pushT = setTimeout(() => push().catch((e) => setStatus('☁️ 저장 실패 — ' + e.message)), 2000); }

  /** 앱을 열 때: 서버가 최신이면 받아오고, 이 기기에 안 올린 수정이 있으면 합쳐서 올림 */
  async function pull() {
    if (!code()) return;
    setStatus('☁️ 불러오는 중…');
    const d = await call('GET');
    const srv = d.state, sTs = srv?._saved ? Date.parse(srv._saved) : 0, lTs = +ls.get(LTS) || 0;
    if (!srv) { await push(); return; }
    if (lTs > sTs) { const m = merge(snapshot(), srv); apply(m); await push(); return; }
    apply(srv); ls.set(LTS, String(sTs)); lastSent = JSON.stringify(snapshot()); setStatus('☁️ 불러옴 ' + hhmm());
  }

  async function connect(c) {
    if (!CODE_RE.test(c)) { setStatus('코드는 4~24자 (영문·숫자·한글·-_)'); return; }
    if (code() === c) return pull();
    // 다른 사람 코드가 이미 연결돼 있으면: 먼저 올리고(실패하면 멈춤) 이 기기에서 비움
    const switching = !!code();
    if (switching) { try { await push(); } catch (e) { setStatus('지금 기록을 올리지 못해 바꾸지 않았어요 — ' + e.message); return; } apply({}); ls.set(CODE, null); }
    setStatus('☁️ 확인 중…');
    let srv;
    try { srv = (await call('GET', null, c)).state; } catch (e) { setStatus('☁️ 연결 실패 — ' + e.message); return; }
    ls.set(CODE, c);
    if (!srv) { await push().catch((e) => setStatus('☁️ 저장 실패 — ' + e.message)); setStatus(hasLocal() ? '이 기기에 있던 기록을 이 코드로 올렸어요' : '새 코드예요 — 기록을 넣으면 이 코드에 저장돼요'); render(); return; }
    if (!switching && hasLocal() && window.confirm('이 기기에 코드 없이 넣어 둔 기록이 있어요. 이 코드의 기록과 합칠까요?\n(취소하면 이 기기 기록은 지우고 코드의 기록만 불러와요)')) { apply(merge(snapshot(), srv)); await push().catch(() => {}); }
    else { apply(srv); ls.set(LTS, String(Date.parse(srv._saved) || Date.now())); lastSent = JSON.stringify(snapshot()); }
    setStatus('☁️ 불러옴 ' + hhmm()); render();
  }
  async function logout() {
    if (!code()) return;
    try { await push(); } catch (e) { if (!window.confirm('서버에 올리지 못한 수정이 있을 수 있어요. 그래도 이 기기에서 지울까요?')) return; }
    apply({}); ls.set(CODE, null); ls.set(LTS, null); setStatus('이 기기에서 기록을 지우고 코드를 해제했어요'); render();
  }

  function badge() {
    const b = $('#who-btn'); if (!b) return;
    const c = code();
    b.innerHTML = c ? `👤 ${esc(mask(c))} <span aria-hidden="true">${/실패/.test(status) ? '⚠️' : '☁️'}</span>` : '👤 코드 연결';
    b.setAttribute('aria-label', c ? `송금 관리 코드 ${mask(c)} 연결됨` : '송금 관리 코드 연결');
  }
  function render() {
    const p = $('#who-panel'); if (!p) return;
    const c = code();
    p.innerHTML = `<h2>👤 송금 관리 코드</h2>
      <p class="hint">사람마다 코드를 하나씩 쓰면 보내는 금액·송금 기록·매달 계획·월말 잔액·목표 환율이 그 코드에 따로 저장돼요. 같은 코드를 넣으면 휴대폰·PC 어디서든 이어지고, 한 기기를 여럿이 써도 코드를 바꾸면 각자 기록만 보여요. 서버(English Trainer)에는 코드 원문이 아니라 암호화한 값으로만 보관돼요.</p>
      ${c ? `<p>연결된 코드: <b class="num">${esc(mask(c))}</b> <span class="hint" id="who-st">${esc(status)}</span></p>
        <div class="who-row"><button type="button" id="who-sync">지금 동기화</button><button type="button" id="who-switch">다른 코드로 바꾸기</button><button type="button" id="who-out">로그아웃 (이 기기 기록 지움)</button></div>
        <div class="who-row" id="who-sw" hidden><input id="who-in" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="24" placeholder="바꿀 코드 (4~24자)"><button type="button" id="who-go">바꾸기</button></div>`
      : `<div class="who-row"><input id="who-in" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="24" placeholder="내 코드 (4~24자)"><button type="button" id="who-go">연결</button></div>
        <p class="hint" id="who-st">${esc(status)}</p>`}
      <p class="hint">코드는 비밀번호처럼 다뤄 주세요 — 코드를 아는 사람은 그 기록을 볼 수 있어요. 숫자 4자리처럼 짧은 코드는 추측되기 쉬우니, 남과 겹치지 않는 코드를 쓰세요(서버는 한 곳에서 짧은 시간에 너무 많이 시도하면 막아요).</p>`;
    badge();
  }

  document.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.id === 'who-btn') { const p = $('#who-panel'); p.hidden = !p.hidden; if (!p.hidden) { render(); $('#who-in')?.focus(); } return; }
    if (t.id === 'who-go') { connect(($('#who-in')?.value || '').trim()); return; }
    if (t.id === 'who-sync') { pull().catch((er) => setStatus('☁️ 동기화 실패 — ' + er.message)); return; }
    if (t.id === 'who-switch') { const s = $('#who-sw'); s.hidden = !s.hidden; if (!s.hidden) $('#who-in')?.focus(); return; }
    if (t.id === 'who-out') logout();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'who-in') connect(e.target.value.trim()); });
  window.addEventListener('fx:saved', (e) => { if (KEYS.includes(e.detail)) schedule(); });
  // 탭을 닫거나 다른 앱으로 갈 때 남은 저장을 바로 올림
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && pushT) push().catch(() => {}); });

  function mount() {
    const h = $('header'); if (!h || $('#who-btn')) return;
    const b = document.createElement('button'); b.type = 'button'; b.id = 'who-btn'; b.className = 'who-btn'; const h1 = h.querySelector('h1'); if (h1) h1.after(b); else h.appendChild(b);
    const p = document.createElement('section'); p.className = 'panel who-panel'; p.id = 'who-panel'; p.hidden = true; h.after(p);
    render();
    if (code()) pull().catch((e) => setStatus('☁️ 불러오기 실패 — ' + e.message));
  }
  window.FXSync = { saved: (k) => window.dispatchEvent(new CustomEvent('fx:saved', { detail: k })) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
