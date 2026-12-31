// 환율이 왜 움직였나(오늘) · 경제 발표 캘린더(오늘) · 큰 사건 모아 보기(전망)
// 소식·지금 환율: News_Summary 저장소 live 브랜치의 market-live.json (약 30분마다 덮어씀, 마켓 레이더와 같은 파일).
// 발표일: web/notes/econ.json (공식 일정, 확인일 함께). 지난 발표 날 움직임: web/data/econ-moves.json (scripts/econ_moves.py).
(function (root) {
  'use strict';
  const SRC = 'https://raw.githubusercontent.com/dkwo284-max/News_Summary/live/market-live.json';
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const CUR = { KRW: { ko: '원화', col: 'var(--c-krw)' }, NZD: { ko: 'NZ달러', col: 'var(--c-nzd)' }, AUD: { ko: '호주달러', col: 'var(--ug-au)' }, USD: { ko: '달러', col: 'var(--ug-us)' } }, CS = Object.keys(CUR);
  const PAIR = { NZDKRW: ['NZ달러/원', 1], USDKRW: ['달러/원', 1], NZDUSD: ['NZ달러/달러', 4], AUDUSD: ['호주달러/달러', 4] };
  const sg = (v, d = 2) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}%`;

  // ── 계산 (tests/live_test.js) ──
  // 통화 하나의 힘 = 네 통화를 똑같이 담은 바구니와 견준 값. 시작일을 0% 로 놓고 그 뒤 몇 % 움직였나
  function strength(s, from) {
    let i0 = 0; while (i0 < s.d.length - 1 && s.d[i0 + 1] <= from) i0++;   // 시작일(휴일이면 그 앞 고시일)
    const lg = (i) => { const k = s.KRW[i], u = s.USD[i], a = s.AUD[i]; if (!(k > 0 && u > 0 && a > 0)) return null; const v = { NZD: 0, KRW: -Math.log(k), USD: -Math.log(u), AUD: -Math.log(a) }, m = CS.reduce((t, c) => t + v[c], 0) / 4; CS.forEach((c) => { v[c] -= m; }); return v; };
    const b = lg(i0), out = { d: [], v: { KRW: [], NZD: [], AUD: [], USD: [] } }; if (!b) return out;
    for (let i = i0; i < s.d.length; i++) { const x = lg(i); if (!x) continue; out.d.push(s.d[i]); CS.forEach((c) => out.v[c].push((Math.exp(x[c] - b[c]) - 1) * 100)); }
    return out;
  }
  // 오늘 움직임을 평소(하루 표준편차)와 견준 말
  function size(p) { if (!p || !p.sd || p.c == null) return ['', '']; const z = Math.abs(p.c) / p.sd; return z >= 2 ? ['평소보다 훨씬 크게', 'x'] : z >= 1.2 ? ['평소보다 크게', 'm'] : ['평소 범위', '']; }
  function upcoming(E, now, keep) {
    const out = [];
    ((E && E.events) || []).forEach((e) => { if (keep !== 'all' && e.c !== keep) return; (e.items || []).forEach((x) => { const t = Date.parse(x.at); if (t > now - 36e5) out.push({ e, x, t }); }); });
    return out.sort((a, b) => a.t - b.t);
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = { strength, size, upcoming, CS }; return; }

  const $ = (s) => document.querySelector(s), https = (u) => (/^https:\/\//.test(u || '') ? u : ''), get = (u) => fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  let V = null, at = 0, D = null, E = null, M = null;
  const st = { c: 'all', n: 5, more: new Set(), iss: '', cc: 'all', en: 5, tip: null };
  const ago = (iso) => { const m = Math.max(0, (Date.now() - Date.parse(iso)) / 6e4); return m < 60 ? `${Math.max(1, Math.round(m))}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`; };
  const fresh = () => (V && V.items ? V.items.filter((i) => !i.hide && Date.now() - Date.parse(i.at) < 48 * 36e5) : []);
  const bd = (c) => `<span class="lv-b" style="--c:${CUR[c].col}">${CUR[c].ko}</span>`;
  const row = (i) => { const m = i.more || [], op = st.more.has(i.id); return `<li><div class="lv-h">${i.cur.filter((c) => CUR[c]).map(bd).join('')}<time>${ago(i.at)}</time><span>${esc(i.src)}</span>${m.length ? `<button type="button" data-lvm="${esc(i.id)}" aria-expanded="${op}">기사 ${m.length + 1}건 ${op ? '⌃' : '⌄'}</button>` : ''}</div><a href="${esc(https(i.url))}" target="_blank" rel="noopener">${esc(i.ko || i.t)}</a>${op ? `<ul class="lv-m">${m.map((x) => `<li>${esc(x.src)} · <a href="${esc(https(x.url))}" target="_blank" rel="noopener">${esc(x.t)}</a></li>`).join('')}</ul>` : ''}</li>`; };

  function why() {
    const box = $('#lv-panel'); if (!box) return;
    if (V === null) return;
    const P = V && V.fx && V.fx.pairs, all = fresh().filter((i) => i.cur.length), a = V && V.fx && V.fx.alert, late = V ? (Date.now() - Date.parse(V.generated_at)) / 36e5 : 0;
    box.hidden = !V; if (!V) return;
    const rows = st.c === 'all' ? all : all.filter((i) => i.cur.includes(st.c));
    box.innerHTML = `<div class="lv-top"><h2>환율이 왜 움직였나</h2><span class="hint${late > 3 ? ' lv-late' : ''}">${ago(V.generated_at)} 확인${late > 3 ? ' · 늦어지고 있어요' : ''}</span></div>
      ${P ? `<div class="lv-px">${Object.entries(PAIR).filter(([k]) => P[k]).map(([k, [n, d]]) => { const p = P[k], z = size(p); return `<div><span>${n}</span><b class="num">${p.p.toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d })}</b><small class="${z[1]}"><i class="${p.c > 0 ? 'up' : p.c < 0 ? 'down' : ''}">${sg(p.c)}</i> ${z[0]}</small></div>`; }).join('')}</div>` : ''}
      ${a && PAIR[a.pair] ? `<div class="lv-al"><b>${PAIR[a.pair][0]} ${sg(a.c)}, 평소 하루 움직임의 ${a.x}배</b><span>${ago(a.first)}부터 크게 움직였어요.</span></div>` : ''}
      <div class="seg lv-seg" role="group" aria-label="통화 고르기">${[['all', '전체'], ...CS.map((c) => [c, CUR[c].ko])].map(([k, l]) => `<button type="button" data-lvc="${k}" aria-pressed="${k === st.c}">${l}</button>`).join('')}</div>
      ${rows.length ? `<ul class="lv-l">${rows.slice(0, st.n).map(row).join('')}</ul>` : '<p class="hint">최근 이틀 사이 이 통화 소식이 없어요.</p>'}
      ${rows.length > st.n ? `<button type="button" class="more" data-lvn>${Math.min(15, rows.length - st.n)}건 더 보기</button>` : ''}
      <p class="hint">위 숫자는 어제 마감과 견준 값이에요. 소식은 같은 때 나온 것일 뿐, 환율이 움직인 원인이라고 단정할 수 없어요. 낮에는 약 30분, 밤에는 더 드물게 모으고, 영어 제목은 AI가 옮겼어요.</p>`;
  }

  // ── 큰 사건 ──
  function chart(S, w) {
    const H = 210, l = 34, r = 66, t = 10, b = 22, n = S.d.length, all = CS.flatMap((c) => S.v[c]), hi = Math.max(1, ...all), lo = Math.min(-1, ...all), pad = (hi - lo) * 0.08;
    const X = (i) => l + (w - l - r) * (n < 2 ? 0 : i / (n - 1)), Y = (v) => t + (H - t - b) * (hi + pad - v) / (hi - lo + 2 * pad), step = [0.5, 1, 2, 5, 10, 20].find((s) => (hi - lo) / s <= 5) || 50;
    let g = ''; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) g += `<line x1="${l}" x2="${w - r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)" stroke-width="${Math.abs(v) < 1e-9 ? 1.5 : 1}"/><text x="${l - 5}" y="${Y(v) + 4}" text-anchor="end">${v > 0 ? '+' : v < 0 ? '−' : ''}${+Math.abs(v).toFixed(1)}%</text>`;
    const ends = CS.map((c) => ({ c, v: S.v[c][n - 1], y: Y(S.v[c][n - 1]) })).sort((a, z) => a.y - z.y);
    for (let k = 1; k < 4; k++) if (ends[k].y - ends[k - 1].y < 15) ends[k].y = ends[k - 1].y + 15;
    const over = ends[3].y - (H - b); if (over > 0) for (let k = 3, y = H - b; k >= 0; k--, y -= 15) ends[k].y = Math.min(ends[k].y, y);
    const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
    return `<svg viewBox="0 0 ${w} ${H}" width="${w}" height="${H}" role="img" aria-label="${esc(ends.map((e) => `${CUR[e.c].ko} ${sg(e.v, 1)}`).join(', '))}">${g}<text x="${l}" y="${H - 5}">${md(S.d[0])}</text><text x="${w - r}" y="${H - 5}" text-anchor="end">${md(S.d[n - 1])}</text>
      ${CS.map((c) => `<polyline points="${S.v[c].map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}" fill="none" stroke="${CUR[c].col}" stroke-width="2" stroke-linejoin="round"/><circle cx="${X(n - 1)}" cy="${Y(S.v[c][n - 1])}" r="4" fill="${CUR[c].col}" stroke="var(--surface)" stroke-width="2"/>`).join('')}
      ${ends.map((e) => `<text class="e" x="${w - r + 8}" y="${e.y + 4}">${CUR[e.c].ko}</text>`).join('')}<line id="is-x" y1="${t}" y2="${H - b}" stroke="var(--muted)" stroke-dasharray="3 3" visibility="hidden"/></svg>`;
  }
  let cur = null;
  function issues() {
    const box = $('#is-panel'); if (!box || !V || !D) return;
    const I = V.issues || []; box.hidden = !I.length; if (!I.length) return;
    if (!I.some((x) => x.k === st.iss)) st.iss = I[0].k;
    const x = I.find((q) => q.k === st.iss), s = D.series, end = s.d[s.d.length - 1], m30 = new Date(Date.parse(end) - 30 * 864e5).toISOString().slice(0, 10);
    const from = x.since && Date.parse(end) - Date.parse(x.since) >= 3 * 864e5 ? x.since : m30, S = strength(s, from), news = fresh().filter((i) => i.tp.includes(x.k)), w = Math.max(270, Math.min(860, box.clientWidth - 34));
    const last = CS.map((c) => [c, S.v[c][S.d.length - 1]]).sort((a, b) => b[1] - a[1]), md = (d) => `${+d.slice(5, 7)}월 ${+d.slice(8)}일`; cur = S;
    box.innerHTML = `<h2>큰 사건 모아 보기</h2><div class="seg lv-seg" role="group" aria-label="사건 고르기">${I.map((q) => `<button type="button" data-is="${esc(q.k)}" aria-pressed="${q.k === x.k}">${esc(q.ko)} <small>${q.n}</small></button>`).join('')}</div>
      <p><b>${from === x.since ? `${md(from)} 이 사건이 커진 뒤` : `최근 30일`}</b> ${CUR[last[0][0]].ko}가 가장 강했고(${sg(last[0][1], 1)}), ${CUR[last[3][0]].ko}가 가장 약했어요(${sg(last[3][1], 1)}).</p>
      <div class="is-ch" style="min-height:210px">${chart(S, w)}</div><p class="hint is-tip" id="is-tip">그래프를 짚으면 그날 값이 나와요. 네 통화 묶음의 평균과 견준 값이에요.</p>
      <details class="vt"><summary>표로 보기</summary><table><thead><tr><th>통화</th><th class="r">${md(S.d[0])} 뒤</th></tr></thead><tbody>${last.map(([c, v]) => `<tr><td>${CUR[c].ko}</td><td class="r num">${sg(v)}</td></tr>`).join('')}</tbody></table></details>
      <ul class="lv-l">${news.slice(0, 5).map(row).join('')}</ul>
      <p class="hint">${from === x.since ? '시작일은 이 지역의 군사 사건 기록이 평소의 두 배를 넘기 시작한 날이에요. ' : '시작한 날을 자료로 정하기 어려운 사건이라 최근 30일을 보여 줘요. '}같은 기간에 금리 같은 다른 일도 있었으니, 이 사건 때문에 움직였다는 뜻은 아니에요.</p>`;
    const g = box.querySelector('svg');
    const read = (e) => { const r = g.getBoundingClientRect(), n = S.d.length, i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) * w / r.width - 34) / (w - 100) * (n - 1)))), L = g.querySelector('#is-x'), px = 34 + (w - 100) * (n < 2 ? 0 : i / (n - 1)); L.setAttribute('x1', px); L.setAttribute('x2', px); L.setAttribute('visibility', 'visible'); $('#is-tip').textContent = `${md(S.d[i])} · ${CS.map((c) => `${CUR[c].ko} ${sg(S.v[c][i], 1)}`).join(' · ')}`; };
    g.addEventListener('pointermove', read); g.addEventListener('pointerdown', read);
  }

  // ── 경제 발표 캘린더 ──
  const FL = { kr: '🇰🇷', nz: '🇳🇿', au: '🇦🇺', us: '🇺🇸' }, CN = { kr: '한국', nz: '뉴질랜드', au: '호주', us: '미국' };
  function econ() {
    const box = $('#ec-panel'); if (!box) return;
    const now = Date.now(), rows = upcoming(E, now, st.cc); box.hidden = !upcoming(E, now, 'all').length; if (box.hidden) return;
    const nz = (t, o) => new Date(t).toLocaleString('ko-KR', { timeZone: 'Pacific/Auckland', ...o }), day = (t) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Pacific/Auckland' }), today = day(now);
    const mv = (e) => { const m = M && M.events && M.events[e.id], p = m && m.NZDKRW; if (!p || p.n < 4) return ''; const x = p.med / p.typ, mx = Math.max(p.med, p.typ, 0.01);
      return `<details class="ec-m"><summary>지난 ${p.n}번: ${x >= 1.25 ? `평소의 ${x.toFixed(1)}배` : x <= 0.8 ? '평소보다 조용' : '평소와 비슷'}</summary><div class="ec-b"><span>발표 뒤 하루</span><i><em style="width:${(p.med / mx * 100).toFixed(0)}%"></em></i><b class="num">${p.med.toFixed(2)}%</b><span>평소 하루</span><i><em class="t" style="width:${(p.typ / mx * 100).toFixed(0)}%"></em></i><b class="num">${p.typ.toFixed(2)}%</b></div><p class="hint">NZ달러/원이 오르든 내리든 움직인 폭의 가운데값이에요.${p.last ? ` 직전 발표(${+p.last.d.slice(5, 7)}/${+p.last.d.slice(8, 10)}) 뒤에는 ${sg(p.last.c)}.` : ''}${e.note ? ` ${esc(e.note)}` : ''}</p></details>`; };
    box.innerHTML = `<h2>경제 발표 캘린더</h2><div class="seg lv-seg" role="group" aria-label="나라 고르기">${[['all', '전체'], ...Object.entries(CN).filter(([k]) => upcoming(E, now, k).length)].map(([k, l]) => `<button type="button" data-ecc="${k}" aria-pressed="${k === st.cc}">${l}</button>`).join('')}</div>
      ${rows.length ? `<ul class="mt">${rows.slice(0, st.en).map(({ e, x, t }) => { const n = Math.round((Date.parse(day(t)) - Date.parse(today)) / 864e5); return `<li class="ec"><span class="d"><b>${n <= 0 ? '오늘' : `D-${n}`}</b><small>${nz(t, { month: 'numeric', day: 'numeric' })} (${nz(t, { weekday: 'short' })})</small></span><span class="n"><b>${FL[e.c]} ${esc(e.ko)}</b><small>${x.ref ? `${esc(x.ref)} · ` : ''}${nz(t, { hour: 'numeric', minute: '2-digit' })}</small>${mv(e)}</span></li>`; }).join('')}</ul>` : '<p class="hint">확인된 발표 일정이 없어요.</p>'}
      ${rows.length > st.en ? '<button type="button" class="more" data-ecn>다음 일정 더 보기</button>' : ''}
      <p class="hint">오클랜드 시각이에요. 각 통계 기관의 공식 일정에서 옮겼고${E.checked ? ` ${+E.checked.slice(5, 7)}월 ${+E.checked.slice(8)}일에 확인했어요` : ''}. ${E.missing ? `${esc(E.missing.ko)}는 공식 일정표를 읽지 못해 아직 넣지 않았어요. ` : ''}발표가 어느 쪽으로 움직일지는 알 수 없어요.</p>${E.sources ? `<details class="vt"><summary>출처</summary><div class="eb">${E.sources.map((s) => `<a href="${esc(https(s.url))}" target="_blank" rel="noopener">${esc(s.title)}</a>`).join(' · ')}</div></details>` : ''}`;
  }

  function load() { at = Date.now(); return get(SRC).then((d) => { if (d && Array.isArray(d.items)) V = d; else if (!V) V = false; why(); issues(); }); }
  const old = () => Date.now() - at > 29e4;
  setInterval(() => { if (!document.hidden && old()) load(); }, 6e4);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && old()) load(); });
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-lvc],[data-lvm],[data-lvn],[data-is],[data-ecc],[data-ecn],button[data-view],[data-go]'); if (!b) return; const d = b.dataset;
    if (d.lvc) { st.c = d.lvc; st.n = 5; why(); } else if ('lvn' in d) { st.n += 15; why(); }
    else if (d.lvm) { if (st.more.has(d.lvm)) st.more.delete(d.lvm); else st.more.add(d.lvm); why(); issues(); }
    else if (d.is) { st.iss = d.is; issues(); } else if (d.ecc) { st.cc = d.ecc; st.en = 5; econ(); } else if ('ecn' in d) { st.en += 10; econ(); }
    else setTimeout(issues, 0);   // 전망 탭이 열려야 그래프 폭을 잴 수 있다
  });
  let rz; root.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(issues, 150); });
  root.addEventListener('hashchange', () => setTimeout(issues, 0));
  root.addEventListener('fx:data', (e) => { D = e.detail; issues(); }); if (root.__FX) D = root.__FX;
  Promise.all([get('notes/econ.json'), get('data/econ-moves.json')]).then(([a, b]) => { E = a; M = b; econ(); });
  load();
})(typeof window !== 'undefined' ? window : globalThis);
