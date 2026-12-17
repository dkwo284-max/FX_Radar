// 은행 탭 하위 묶음: 요약 · NZD 예금 · 달러·IBKR · 송금 · 지점·ATM · 전체
// 고른 묶음은 body[data-bk] 로 표시하고, 각 섹션의 data-bg(속한 묶음 목록)와 CSS 로 보이기·숨기기.
// 고른 값은 이 기기에만 저장(localStorage)하고 주소에도 남김(#bank/usd) — 링크로 바로 열 수 있게.
(function (root) {
  'use strict';
  const doc = root.document; if (!doc) return;
  const SUBS = [['sum', '요약', '⭐'], ['nzd', 'NZD 예금', '🇳🇿'], ['usd', '달러·IBKR', '💵'], ['send', '송금', '🇰🇷'], ['atm', '지점·ATM', '📍'], ['all', '전체', '📚']];
  const KEY = 'fx.bank.sub', ok = (s) => SUBS.some((x) => x[0] === s);
  const fromHash = () => { const m = /^#bank\/(\w+)/.exec(root.location.hash || ''); return m && ok(m[1]) ? m[1] : null; };
  let cur = 'sum';
  try { const v = root.localStorage.getItem(KEY); if (ok(v)) cur = v; } catch (e) { /* 저장 못 해도 기본값 */ }
  cur = fromHash() || cur;
  const inBank = () => doc.body.dataset.view === 'bank';
  const bar = () => doc.getElementById('bk-sub');

  function draw() {
    doc.body.dataset.bk = cur;
    const b = bar(); if (!b) return;
    b.innerHTML = `<div class="bk-seg" role="tablist" aria-label="은행 탭 묶음">${SUBS.map(([k, l, i]) => `<button type="button" role="tab" data-bsub="${k}" aria-selected="${k === cur}"><span aria-hidden="true">${i}</span>${l}</button>`).join('')}</div>`;
  }
  // 고른 묶음 맨 위로: 막대가 화면 위에 붙어 있을 때(아래로 내려 본 상태)만
  function toTop() {
    const b = bar(); if (!b || !inBank()) return;
    if (b.getBoundingClientRect().top <= 1 && root.scrollY > 0) root.scrollTo(0, 0);
  }
  function set(s, o = {}) {
    if (!ok(s)) return;
    const changed = s !== cur; cur = s;
    try { root.localStorage.setItem(KEY, s); } catch (e) { /* 무시 */ }
    draw();
    if (inBank() && !o.noHash) { try { root.history.replaceState(null, '', `#bank/${s}`); } catch (e) { /* 무시 */ } }
    // 그래프 다시 그리기는 다음 프레임에: 다른 탭에서 넘어올 때는 은행 탭이 보인 뒤라야 폭을 잴 수 있음
    if (changed) { if (o.top !== false) toTop(); const fire = () => root.dispatchEvent(new CustomEvent('bank:sub', { detail: s })); if (root.requestAnimationFrame) root.requestAnimationFrame(fire); else fire(); }
  }

  // 캡처 단계: 다른 탭의 '은행 탭으로' 버튼(data-view="bank" data-bsub="…")이 탭을 바꾸기 전에 묶음부터 고름
  doc.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-bsub],[data-bsub-go]');
    if (t) { const s = t.dataset.bsub || t.dataset.bsubGo; if (t.dataset.bsubGo) { set(s, { top: false }); root.scrollTo(0, 0); } else set(s); return; }
    // 예전 바로가기 링크가 숨은 섹션을 가리키면 그 섹션이 속한 묶음으로 바꿈
    const j = e.target.closest && e.target.closest('.nb-jump a');
    if (j) {
      const el = doc.querySelector(j.getAttribute('href'));
      const g = el && el.dataset.bg && el.dataset.bg.split(/\s+/);
      if (g && !g.includes(cur)) set(g[0], { top: false });
    }
  }, true);
  root.addEventListener('hashchange', () => { const s = fromHash(); if (s && s !== cur) set(s, { noHash: true, top: false }); });
  // 은행 탭을 열 때(아래 탭 버튼은 주소를 #bank 로 바꿈) 고른 묶음을 주소에 다시 붙임
  new MutationObserver(() => {
    if (!inBank()) return;
    if ((root.location.hash || '') === '#bank') { try { root.history.replaceState(null, '', `#bank/${cur}`); } catch (e) { /* 무시 */ } }
  }).observe(doc.body, { attributes: true, attributeFilter: ['data-view'] });

  draw();
  if (inBank() && (root.location.hash || '') === '#bank') { try { root.history.replaceState(null, '', `#bank/${cur}`); } catch (e) { /* 무시 */ } }
  root.FXBankSub = { get: () => cur, set, SUBS };
})(typeof window !== 'undefined' ? window : globalThis);
