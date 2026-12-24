// 첫 화면: 결론 하나 → 내 목표 환율 → 다음 금리 회의. 계산은 decide.js, 방향·금액은 send.js.
(function (root) {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const f0 = (v) => Math.round(v).toLocaleString('ko-KR');
  const f1 = (v) => (Math.round(v * 10) / 10).toLocaleString('ko-KR', { maximumFractionDigits: 1 });
  const pc = (v) => (v == null ? '—' : v < 1 ? '1% 미만' : v > 99 ? '99% 이상' : `${Math.round(v)}%`);
  const FLAG = { nz: '🇳🇿', kr: '🇰🇷', us: '🇺🇸' }, BANK = { nz: '뉴질랜드', kr: '한국', us: '미국' };
  const BIAS = { hike: ['인상 쪽', 'u'], hold: ['동결 쪽', ''], cut: ['인하 쪽', 'd'] };
  const F = root.FXDecide, S = root.FXSend;
  let D = null;
  const now = () => (root.FXApp ? root.FXApp.now() : D.pairs.KRW.last);
  const nzToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Pacific/Auckland' });
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  const dmy = (x) => new Date(x).toLocaleDateString('en-US', { timeZone: 'Pacific/Auckland', month: 'numeric', day: 'numeric' });
  const wd = (d) => '일월화수목금토'[new Date(`${d}T00:00:00Z`).getUTCDay()];

  const where = (p) => (p >= 50 ? `상위 ${Math.max(1, Math.round(100 - p))}%` : `하위 ${Math.max(1, Math.round(p))}%`);

  function conclusion() {
    const s = S.get(), c = F.of(D, s.dir, 'mid'), k = D.pairs.KRW, x = c.x, t = F.dirText(c.d);
    const opp = F.levelName(F.level(k.pct1y, s.dir === 'nz' ? 'kr' : 'nz'));
    $('#hm-concl').className = `hm-c ${c.tone}`;
    $('#hm-concl').innerHTML = `<span class="hm-k">${s.dir === 'nz' ? '뉴질랜드로' : '한국으로'} 보낼 때 · 지금 <b>${esc(c.name)}</b></span><h2>${esc(c.head)}</h2><p>${esc(c.why)}</p>`;
    const rows = [['지금 수준', `최근 1년 중 <b>${where(k.pct1y)}</b>`, `${s.dir === 'nz' ? '낮을수록' : '높을수록'} 유리 · 1년 ${f0(k.lo52)}~${f0(k.hi52)}원`]];
    if (x.h || x.pUp != null) {
      const parts = [];
      if (x.h) parts.push(`규칙 신호 ${x.score >= 0.12 ? '▲' : x.score <= -0.12 ? '▼' : '●'} ${esc(x.h.label)}`);
      if (x.pUp != null) parts.push(`과거 비슷한 때 ${x.pUp >= 50 ? `▲ ${Math.round(x.pUp)}%가 오름` : `▼ ${Math.round(100 - x.pUp)}%가 내림`}`);
      rows.push(['앞으로 3개월', `<b class="${t.cls}">${t.icon} ${esc(t.t)}</b>`, parts.join(' · ')]);
    }
    if (x.row) {
      const a = S.out(x.row.lo90), b = S.out(x.row.hi90), lo = Math.min(a, b), hi = Math.max(a, b), fm = s.dir === 'nz' ? S.nzS : S.wonS;
      rows.push(['기다리면', `3개월 뒤 <b>${fm(lo)} ~ ${fm(hi)}</b>`, `열에 아홉은 이 안 (환율 ${f0(x.row.lo90)}~${f0(x.row.hi90)}원) · 지금은 ${S.outS(now())}`]);
    }
    $('#hm-why').innerHTML = rows.map(([l, v, n]) => `<li><span class="l">${l}</span><span class="v">${v}<small>${n}</small></span></li>`).join('');
    $('#hm-opp').textContent = `반대 방향(${s.dir === 'nz' ? '한국으로' : '뉴질랜드로'})은 지금 '${opp}'이에요. 과거 위치와 규칙으로 낸 참고 답이고, 환율을 맞히는 예측이 아니에요.`;
  }

  // ── 내 목표 환율: { up: 원(이상, 한국으로), dn: 원(이하, 뉴질랜드로) } — My Hub 도 읽는다 ──
  const T = () => { try { return JSON.parse(localStorage.getItem('fx.targets') || '{}') || {}; } catch (e) { return {}; } };
  function saveT(side, v) {
    const t = T(); t[side] = isFinite(v) && v >= 100 && v <= 3000 ? Math.round(v * 100) / 100 : null;
    try { localStorage.setItem('fx.targets', JSON.stringify(t)); } catch (e) { /* 저장 불가 */ }
    if (root.FXSync) root.FXSync.saved('fx.targets');
    target(); root.dispatchEvent(new Event('fx:targets'));
  }
  function target() {
    const box = $('#tg-panel'); if (!box || !D) return;
    const s = S.get(), nz = s.dir === 'nz', side = nz ? 'dn' : 'up', t = T(), v = t[side], r = now(), k = D.pairs.KRW;
    if (!box.firstElementChild) {
      box.innerHTML = `<h2>내 목표 환율</h2><div class="tg-in"><label for="tg-v"><span id="tg-l"></span><span class="sb-in"><input id="tg-v" type="text" inputmode="decimal" autocomplete="off"><i>원</i></span></label><button type="button" id="tg-x">지우기</button></div>
        <div class="tg-ch" id="tg-ch" role="group" aria-label="목표 빠르게 고르기"></div><div id="tg-st"></div><p class="hint" id="tg-nt"></p>`;
    }
    $('#tg-l').textContent = nz ? '이 값 이하로 내려오면' : '이 값 이상으로 오르면';
    const i = $('#tg-v'); if (document.activeElement !== i) i.value = v || '';
    i.placeholder = `예: ${f0(r * (nz ? 0.98 : 1.02))}`;
    $('#tg-x').hidden = !v;
    const sg = nz ? -1 : 1, ch = [2, 4].map((x) => [r * (1 + sg * x / 100), `${nz ? '−' : '+'}${x}%`]);
    const edge = nz ? k.lo52 : k.hi52; if ((edge - r) * sg > 0) ch.push([edge, nz ? '1년 최저' : '1년 최고']);
    $('#tg-ch').innerHTML = ch.map(([x, l]) => { const q = Math.round(x); return `<button type="button" data-tg="${q}" aria-pressed="${q === Math.round(v || 0)}">${f0(q)}원 <small>${l}</small></button>`; }).join('');
    const st = $('#tg-st');
    if (!v) st.innerHTML = '<p class="hint">목표를 넣으면 지금과의 거리와 닿을 확률을 보여 줘요.</p>';
    else if (nz ? r <= v : r >= v) st.innerHTML = `<div class="tg-hit"><b>목표에 닿았어요</b><span>지금 ${f1(r)}원 · 목표 ${f1(v)}원 · ${S.inS()} 보내면 약 ${S.outS(r)}</span></div>`;
    else {
      const P = D.downside && D.downside.pairs && D.downside.pairs.NZD, rows = P && P.scenarios[0] ? P.scenarios[0].rows : [];
      const bars = rows.map((q) => [q.h, F.touch(r, v, q.center * r / P.last, P.vol, q.days)]).filter((q) => q[1] != null);
      const gain = Math.abs(S.out(v) - S.out(r)), fm = nz ? S.nzS : S.wonS;
      st.innerHTML = `<p class="tg-d"><b>${f1(Math.abs(v - r))}원</b> (${f1(Math.abs(v / r - 1) * 100)}%) 더 ${nz ? '내려가야' : '올라야'} 해요 · 닿으면 지금보다 ${fm(gain)} 더 받아요</p>
        ${bars.length ? `<div class="tg-b" role="img" aria-label="목표에 한 번이라도 닿을 확률: ${bars.map((q) => `${q[0]} ${pc(q[1])}`).join(', ')}">${bars.map((q) => `<div><span>${esc(q[0])} 안</span><i><em style="width:${Math.max(1, q[1]).toFixed(1)}%"></em></i><b>${pc(q[1])}</b></div>`).join('')}</div><p class="hint">한 번이라도 닿을 확률이에요(과거 흔들림 기준 추정).</p>` : ''}`;
    }
    const code = (() => { try { return !!localStorage.getItem('fx.code'); } catch (e) { return false; } })();
    $('#tg-nt').textContent = code ? "닿으면 My Hub '내 알림'에 뜨고 카톡으로도 알려요. 카톡은 화~토 오후 3시 41분쯤 한 번 확인하고, 앱 주인 코드에만 가요." : "닿으면 My Hub '내 알림'에 떠요. 맨 위 '👤 코드 연결'을 하면 다른 기기에서도 같은 목표를 보고, 카톡 알림도 받을 수 있어요.";
  }

  // ── 다음 금리 회의 ──
  function meetings() {
    const box = $('#mt-panel'), cb = D.forecast && D.forecast.cb; if (!box) return;
    if (!cb || !cb.banks) { box.hidden = true; return; }
    box.hidden = false;
    const today = nzToday(), m = F.meetings(cb, today, 3);
    const chk = cb.checked_at || cb.generated_at;
    const wait = m.wait.map((w) => `<div class="mt-w"><b>${FLAG[w.b]} ${md(w.date)} ${BANK[w.b]} 회의 결과 반영 전</b><span>아직 결과를 확인하지 못했어요. 아래 금리는 회의 전 값이고, 이 요인은 방향 계산에서 빼 뒀어요.</span></div>`).join('');
    const rows = m.next.map((x) => {
      const n = days(today, x.date), b = x.bank, bi = BIAS[b.bias] || ['', ''], old = b.guidance_old;
      const tag = b.pending ? '<span class="tag">결과 반영 전</span>' : old ? '<span class="tag">새 가이던스 확인 전</span>' : `<span class="tag ${bi[1]}">${bi[0]}</span>`;
      return `<li><span class="d"><b>${n === 0 ? '오늘' : n < 0 ? '결과 대기' : `D-${n}`}</b><small>${md(x.date)} (${wd(x.date)})</small></span><span class="n"><b>${FLAG[x.b]} ${BANK[x.b]}</b><small>지금 ${esc(b.rate_label || `${b.rate}%`)}${b.last && b.last.date ? ` · ${md(b.last.date)} ${b.last.change > 0 ? '인상' : b.last.change < 0 ? '인하' : '동결'}` : ''}</small></span>${tag}</li>`;
    }).join('');
    $('#mt-list').innerHTML = wait + (rows ? `<ul class="mt">${rows}</ul>` : '<p class="hint">예정된 회의 정보가 없어요.</p>');
    const src = Object.entries(cb.banks).filter(([, b]) => b.status === 'press').map(([k]) => BANK[k]);
    $('#mt-nt').textContent = `${chk ? `금리는 ${dmy(chk)}에 확인했어요. ` : ''}${src.length ? `${src.join('·')} 금리는 언론 보도 기준(임시)이에요. ` : ''}회의 날 앞뒤에는 환율이 평소보다 크게 움직일 수 있어요.`;
  }

  function draw() { if (!D || !$('#home')) return; conclusion(); target(); meetings(); }

  document.addEventListener('click', (e) => {
    const b = e.target.closest ? e.target.closest('[data-tg]') : null, side = () => (S.get().dir === 'nz' ? 'dn' : 'up');
    if (b) saveT(side(), +b.dataset.tg);
    else if (e.target.id === 'tg-x') saveT(side(), NaN);
  });
  document.addEventListener('change', (e) => { if (e.target.id === 'tg-v') saveT(S.get().dir === 'nz' ? 'dn' : 'up', parseFloat(String(e.target.value).replace(/[^\d.]/g, ''))); });
  root.addEventListener('fx:data', (e) => { D = e.detail; draw(); });
  ['fx:send', 'fx:live'].forEach((ev) => root.addEventListener(ev, draw));
  root.addEventListener('fx:sync', () => { if (D) target(); });
  if (root.__FX) { D = root.__FX; draw(); }
})(window);
