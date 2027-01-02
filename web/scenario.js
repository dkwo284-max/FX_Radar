// 만약에 더 떨어진다면: 은행 전망과 하락 가정 셋을 1999년부터의 실제 기록과 견준다 (전망 탭).
// 가정은 web/notes/scenarios.json, 과거 빈도는 scripts/scenario.py 가 만든 web/data/scenario.json. 송금 결론(decide.js)에는 섞지 않는다.
(function (root) {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /** 가정 둘을 곱한 원화 범위와 지금(now) 대비 %. side: 1 = 지금보다 위, -1 = 아래, 0 = 지금 이 범위 안 */
  function calc(s, now) {
    const lo = s.nu[0] * s.uk[0], hi = s.nu[1] * s.uk[1];
    return { lo, hi, pl: (lo / now - 1) * 100, ph: (hi / now - 1) * 100, side: now > hi ? -1 : now < lo ? 1 : 0 };
  }
  /** 빈도를 말로: 몇 번 중 한 번꼴 */
  const often = (p) => (p >= 50 ? '자주 있던 크기' : p >= 20 ? '가끔 있던 크기' : p >= 5 ? '드문 크기' : '거의 없던 크기');
  const stale = (asof, today) => (Date.parse(today) - Date.parse(asof)) / 864e5 > 90;
  root.FXScenario = { calc, often, stale };
  if (typeof document === 'undefined') return;

  const $ = (q) => document.querySelector(q), box = $('#sn-panel'); if (!box) return;
  let A = null, H = null, cur = 's1', G = null;
  const won = (v) => Math.round(v).toLocaleString('ko-KR'), n1 = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`;
  const rg = (a, b, f) => `${f(a)}~${f(b)}`, ym = (d) => `${d.slice(0, 4)}년 ${+d.slice(5, 7)}월`, pc = (p) => (p > 0 && p < 1 ? '1% 미만' : `${Math.round(p)}%`);
  const now = () => (root.FXApp && root.FXApp.now()) || H.asof.v, hist = (k) => H.list.find((x) => x.k === k);

  const css = document.createElement('style');
  css.textContent = `#sn-panel h3{margin:0;font-size:15px}.sn-tip{font-size:13px;min-height:1.5em}.sn-ch{position:relative;touch-action:pan-y}.sn-ch svg{display:block;width:100%}#sn-panel svg text{font-family:var(--font);font-size:12px;fill:var(--muted)}#sn-panel svg .b{fill:var(--ink);font-weight:600}
.sn-r{display:grid;gap:6px}.sn-hd,.sn-b{display:grid;grid-template-columns:minmax(0,1fr) 150px 190px;gap:2px 12px;align-items:center}.sn-hd{font-size:12.5px;color:var(--muted);padding:0 11px;align-items:end}
.sn-b{border:1px solid var(--line);border-radius:12px;padding:9px 10px;background:var(--surface);color:var(--ink);text-align:left;font-size:13.5px;line-height:1.4;width:100%}.sn-b[aria-pressed="true"]{border-color:var(--ink);box-shadow:inset 0 0 0 1px var(--ink)}
.sn-b b{font-size:14.5px;display:block}.sn-b small{font-size:12.5px;color:var(--muted);display:block}.sn-b .v{font-family:var(--mono);font-size:15px;white-space:nowrap}.sn-m{display:block;height:8px;border-radius:4px;background:var(--mid-bg);overflow:hidden;margin-top:4px}.sn-m i{display:block;height:100%;background:var(--accent);border-radius:4px}
.sn-now{display:flex;align-items:center;gap:10px;font-size:13px}.sn-now::before,.sn-now::after{content:"";flex:1;border-top:1px dashed var(--muted)}
.sn-d{display:grid;background:var(--mid-bg);border-radius:12px;padding:14px}.sn-d>div{grid-area:1/1;display:grid;gap:10px;align-content:start;font-size:14px;min-width:0}.sn-d>div[aria-hidden]{visibility:hidden}.sn-d dl{margin:0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 14px;font-size:13.5px}.sn-d dt{color:var(--muted)}.sn-d dd{margin:0}.sn-d .num{white-space:nowrap}
.sn-f{margin:0;padding-left:1.1em;display:grid;gap:8px;font-size:14px}.sn-s{border-top:1px solid var(--line);padding-top:12px;display:grid;gap:10px}.sn-k{display:grid;gap:10px;padding-top:10px;font-size:13.5px}.sn-k ul{margin:0;padding-left:1.1em;display:grid;gap:4px}
.sn-wy{display:grid;gap:12px}.sn-wl{display:grid;gap:12px}.sn-w{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:4px 16px;align-items:center;font-size:13.5px}.sn-w small{display:block;font-size:12.5px;color:var(--muted)}.sn-w .on{color:var(--ink)}
.sn-wb{display:grid;grid-template-columns:46px minmax(0,1fr) 40px;gap:8px;align-items:center;font-size:12.5px}.sn-wb b{text-align:right;font-weight:500}.sn-wb .sn-m{position:relative;overflow:visible;margin:0}.sn-wb u{position:absolute;top:-3px;bottom:-3px;width:2px;background:var(--ink)}
@media (max-width:480px){.sn-w{grid-template-columns:minmax(0,1fr)}.sn-hd{grid-template-columns:minmax(0,1fr)}.sn-hd span:not(:last-child){display:none}.sn-hd span:last-child::before{content:'막대: '}.sn-b{grid-template-columns:minmax(0,1fr) auto}.sn-b .q{grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center}.sn-b .q .sn-m{order:-1;margin:0}.sn-b .w{text-align:right}.sn-d dl{grid-template-columns:minmax(0,1fr);gap:2px}.sn-d dd{margin-bottom:6px}.sn-d{padding:12px}}`;
  document.head.append(css);

  const row = (s) => {
    const c = calc(s, now()), h = hist(s.k), p = c.side && h.touch != null ? h.touch : null;
    return `<button type="button" class="sn-b" data-sn="${s.k}" aria-pressed="${s.k === cur}"><span><b>${esc(s.n)}</b><small>${esc(s.s)}</small></span>
<span class="w"><span class="v">${rg(c.lo, c.hi, won)}원</span><small class="num">${n1(c.pl)} ~ ${n1(c.ph)}</small></span>
<span class="q"><span>${p == null ? '지금 이 범위 안' : `<b class="num" style="display:inline;font-size:14px">${pc(p)}</b> <small style="display:inline">${often(p)}</small>`}</span><span class="sn-m"><i style="width:${p == null ? 100 : p}%"></i></span></span></button>`;
  };
  function detail(s) {
    const c = calc(s, now()), h = hist(s.k), S = root.FXSend, a = H.asof, two = (r, x, f) => `${f(x)} → <b>${rg(r[0], r[1], f)}</b> <span class="hint num">(${n1((r[0] / x - 1) * 100)} ~ ${n1((r[1] / x - 1) * 100)})</span>`;
    const m = A.banks.mid, yr = h.both ? h.both.yr : [], ys = yr.length > 5 ? `${yr.length}개 해에 걸침` : yr.map((y) => `${y}년`).join('·');
    return `<div${s.k === cur ? '' : ' aria-hidden="true"'}><p>${esc(s.why)}${s.k === 'up' ? ` ${esc(m.on)} 숫자(${esc(m.nu[0])} ${m.nu[1].toFixed(3)} × ${esc(m.uk[0])} ${won(m.uk[1])}원)로는 약 ${won(m.nu[1] * m.uk[1])}원이라, 반등은 하반기 이야기예요.` : ''}</p>
<dl><dt>1 NZ달러의 달러 값</dt><dd class="n">${two(s.nu, a.nu, (v) => v.toFixed(3))}</dd><dt>1달러의 원화 값</dt><dd class="n">${two(s.uk, a.uk, won)}</dd>
<dt>둘이 한 해에 함께 이만큼</dt><dd>${h.both ? `${pc(h.both.p)}${ys ? ` <span class="hint">(${ys})</span>` : ''}` : '둘 중 하나는 이미 이 범위 안'}</dd>
<dt>마지막으로 이 환율</dt><dd>${h.last ? ym(h.last) : '지금'}</dd>
${S ? `<dt>${esc(S.inS())}을 보내면</dt><dd>지금 ${S.outS(now())} → <b>${S.get().dir === 'nz' ? `${S.outS(c.hi)}~${S.outS(c.lo)}` : `${S.outS(c.lo)}~${S.outS(c.hi)}`}</b></dd>` : ''}</dl></div>`;
  }

  function chart() {
    const el = $('#sn-chart'), W = Math.round(el.clientWidth); if (!W) return;
    const v = H.line.v, n = v.length, L = 34, R = 10, T = 10, B = 208, lo = Math.floor(Math.min(...v) / 50) * 50, hi = Math.max(1000, ...v), x = (i) => L + i / (n - 1) * (W - L - R), y = (q) => B - (q - lo) / (hi - lo) * (B - T);
    const y0 = +H.line.ym0.slice(0, 4), m0 = +H.line.ym0.slice(5, 7) - 1, c = calc(A.list.find((s) => s.k === cur), now()); let g = '';
    for (let q = Math.ceil(lo / 100) * 100; q <= hi; q += 100) g += `<path d="M${L} ${y(q).toFixed(1)}H${W - R}" stroke="var(--line)"/><text x="${L - 6}" y="${(y(q) + 4).toFixed(1)}" text-anchor="end">${q}</text>`;
    for (let t = 2000; t < y0 + n / 12; t += W < 500 ? 10 : 5) { const i = (t - y0) * 12 - m0; if (i >= 0 && x(i) < W - 20) g += `<text x="${x(i).toFixed(1)}" y="${B + 18}" text-anchor="middle">${t}</text>`; }
    const top = y(c.hi), hgt = Math.max(3, y(c.lo) - top), e = now();
    el.innerHTML = `<svg viewBox="0 0 ${W} 232" height="232" role="img" aria-label="1999년부터의 NZD/KRW 월평균과 고른 가정의 범위 ${rg(c.lo, c.hi, won)}원">${g}<rect x="${L}" y="${top.toFixed(1)}" width="${W - L - R}" height="${hgt.toFixed(1)}" fill="var(--accent)" opacity=".24"/>
<path d="${v.map((q, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(q).toFixed(1)}`).join('')}L${(W - R).toFixed(1)} ${y(e).toFixed(1)}" fill="none" stroke="var(--c-nzd)" stroke-width="2" stroke-linejoin="round"/>
<circle cx="${W - R}" cy="${y(e).toFixed(1)}" r="5" fill="var(--ink)" stroke="var(--surface)" stroke-width="2"/><g id="sn-x"></g></svg>`;
    G = { W, L, R, n, x, y, y0, m0, B, T }; tip(-1);
  }
  function tip(i) {
    const c = calc(A.list.find((s) => s.k === cur), now());
    if (i < 0) { $('#sn-tip').innerHTML = `지금 <b>${won(now())}원</b> · 색칠한 띠 = ${rg(c.lo, c.hi, won)}원`; $('#sn-x').innerHTML = ''; return; }
    const m = G.m0 + i, q = H.line.v[i]; $('#sn-tip').innerHTML = `${G.y0 + Math.floor(m / 12)}년 ${m % 12 + 1}월 평균 <b>${won(q)}원</b>`;
    $('#sn-x').innerHTML = `<path d="M${G.x(i).toFixed(1)} ${G.T}V${G.B}" stroke="var(--muted)"/><circle cx="${G.x(i).toFixed(1)}" cy="${G.y(q).toFixed(1)}" r="4" fill="var(--c-nzd)" stroke="var(--surface)" stroke-width="2"/>`;
  }

  function facts() {
    const k = H.like.filter((x) => x.y1 != null), t = H.like.find((x) => x.y1 == null), m = A.banks.miss, mn = k.map((x) => -x.min).sort((p, q) => p - q);
    const out = [`<b>NZ달러와 원화는 보통 함께 세지거나 약해져요.</b> 그래서 한쪽만 약해져 생기는 큰 하락은 흔하지 않아요.${H.y1.nu < 0 && H.y1.uk < 0 ? ` 지금은 둘이 갈라진 드문 때예요(1년 새 NZ달러 ${n1(H.y1.nu)}, 원화로 잰 달러 값 ${n1(H.y1.uk)}).` : ''}`];
    if (k.length) out.push(`<b>이번처럼 빠르게 떨어진 적은 ${k.length}번(${k.map((x) => `${x.d.slice(0, 4)}년`).join('·')})이에요.</b> 그 뒤 1년 안에 ${Math.round(mn[0])}~${Math.round(mn[mn.length - 1])}% 더 내려갔고, 1년 뒤에는 처음보다 ${k.map((x) => n1(x.y1)).join(', ')}였어요.${t ? ` 이번에는 ${ym(t.d)} ${won(t.v)}원에서 이미 ${Math.abs(t.min).toFixed(0)}% 내려왔어요.` : ''} ${k.length}번뿐이라 규칙으로 보기는 어려워요.`);
    out.push(`<b>은행 전망도 크게 빗나가요.</b> ${esc(m.n)}는 ${+m.on.slice(5, 7)}월 ${+m.on.slice(8)}일에 ${esc(m.for)}을 ${m.v.toFixed(3)}달러로 봤는데, 실제로는 ${m.act.toFixed(3)}달러였어요.`);
    return out.map((x) => `<li>${x}</li>`).join('');
  }
  // 하락 이유로 꼽히는 것들: 그 요인이 컸던 달에 환율이 그해·다음 해 내린 비율. 세로 눈금 = 아무 달이나 잡았을 때
  const n0 = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v))}`;
  const WHY = {
    exp: ['한국 수출 급증 (반도체)', (x) => `3개월 평균이 1년 전보다 ${n0(x.now)}%`, (x) => `${Math.round(x.cut)}% 넘게 늘 때`],
    gap: ['한국과 뉴질랜드의 수출 차이', () => `한국 ${n0(H.why.kx)}%, 뉴질랜드 ${n0(H.why.nx)}%`, (x) => `한국이 ${Math.round(x.cut)}%p 넘게 빠를 때`],
    res: ['한국 외환보유액 증가', (x) => `1년 전보다 ${n1(x.now)}`, (x) => `${Math.round(x.cut)}% 넘게 늘 때`],
    rate: ['금리 차 축소 (뉴질랜드−한국)', (x) => (Math.abs(x.now) < 0.1 ? '1년 전과 거의 같음' : `1년 새 ${n1(x.now)}p`), () => '1%p 넘게 줄 때'],
  };
  function reasons() {
    const w = H.why, bar = (l, v, b) => `<span class="sn-wb"><span>${l}</span><span class="sn-m"><i style="width:${v}%"></i><u style="left:${b}%"></u></span><b class="num">${v}%</b></span>`;
    const far = Math.max(...w.list.map((x) => x.next - w.base.next)), a = w.all, lo = Math.min(...A.banks.uk.map((b) => b.v)), hi = Math.max(...A.banks.uk.map((b) => b.v));
    return `<p class="hint">요인이 컸던 때 환율이 내린 비율이에요. 세로 눈금은 아무 달이나 잡았을 때(그해 ${w.base.same}%, 다음 해 ${w.base.next}%)예요.</p>
<div class="sn-wl">${w.list.map((x) => { const t = WHY[x.k]; return `<div class="sn-w"><span><b>${t[0]}</b><small>지금(${+x.m.slice(5)}월) ${t[1](x)}</small><small>과거 기준: ${t[2](x)}${x.on ? ' · <b class="on">지금 해당</b>' : ''}</small></span><span>${bar('그해', x.same, w.base.same)}${bar('다음 해', x.next, w.base.next)}</span></div>`; }).join('')}</div>
<ul class="sn-f"><li><b>${far < 10 ? '앞날을 알려 준 요인은 없었어요.' : '다음 해에 더 자주 내린 요인도 있었어요.'}</b> ${far < 10 ? '다음 해에 환율이 내린 비율은 넷 모두 평소와 비슷하거나 낮았어요. 이미 벌어진 하락을 설명하는 데까지예요.' : '다만 겹치는 기간이 많아 규칙으로 보기는 어려워요.'}</li>
<li><b>수출 급증, 수출 차이, 보유액 증가가 함께였던 ${a.n}달</b>에는 환율이 그해 평균 ${n1(a.avg[0])}, 다음 해 평균 ${n1(a.avg[1])} 움직였어요.</li>
<li><b>원화만 더 세진다면 ${won(H.asof.nu * lo)}~${won(H.asof.nu * hi)}원이에요.</b> NZ달러가 지금 그대로이고 원화만 은행 전망(${won(lo)}~${won(hi)}원)까지 세질 때예요. 그 아래로 가려면 NZ달러도 더 약해져야 해요.</li>
<li><b>뉴질랜드 중앙은행은 환율을 떠받치는 일을 검토하지 않았다고 했어요.</b> 쓸 수 있는 외화는 NZ$${A.rbnz.v}억(${esc(A.rbnz.m)})이에요. <a href="${esc(A.rbnz.u)}" target="_blank" rel="noopener">기사</a> <span class="hint">(${esc(A.rbnz.d)})</span></li></ul>`;
  }
  function signs() {
    const a = H.asof, s = A.list.find((x) => x.k === 's1'), on = (v, x) => (v <= x ? '이미 내려왔어요' : `지금보다 ${((1 - x / v) * 100).toFixed(1)}% 아래`);
    return `<li>1 NZ달러가 <b class="num">${A.line.v}달러</b> 아래로 내려가는지 <span class="hint">(${esc(A.line.t)}. ${on(a.nu, A.line.v)})</span></li><li>1달러가 <b class="num">${won(s.uk[1])}원</b> 아래로 내려가는지 <span class="hint">(${on(a.uk, s.uk[1])})</span></li><li>반대로 한국 수출 증가율이 꺾이는지 <span class="hint">(지금 ${n0(H.why.kx)}%. 꺾이면 원화 강세의 이유 하나가 약해져요)</span></li>`;
  }
  const bank = (b, f) => `<li><a href="${esc(b.u)}" target="_blank" rel="noopener">${esc(b.n)}</a> ${f(b.v)} <span class="hint">(${esc(b.d)}${b.read ? ', 원문 확인' : ', 보도'}${b.x ? `. ${esc(b.x)}` : ''})</span></li>`;

  function draw() {
    if (!A || !H) return;
    const [u, ...dn] = A.list, old = stale(A.asof, new Date().toISOString().slice(0, 10));
    if (!box.firstElementChild) {
      box.innerHTML = `<h2>만약에 더 떨어진다면 <span class="hint">1 NZ달러의 원화 값</span></h2><p class="hint">예측이 아니라 <b>가정</b>이에요. 은행 전망과 하락 가정 셋을 1999년부터의 실제 기록과 견줬어요. ‘지금 보낼까’ 결론에는 넣지 않았어요.</p>
<p class="hint" id="sn-old" hidden></p><div><p class="sn-tip num" id="sn-tip"></p><div class="sn-ch" id="sn-chart"></div></div>
<div class="sn-r" id="sn-rows" role="group" aria-label="가정 고르기"></div><div class="sn-d" id="sn-d" aria-live="polite"></div>
<div class="sn-s"><h3>하락 이유로 꼽히는 것들</h3><div class="sn-wy" id="sn-w"></div></div>
<div class="sn-s"><h3>하락이 이어지는지 먼저 볼 숫자</h3><ul class="sn-f" id="sn-g"></ul></div>
<details class="pdet"><summary>비슷하게 떨어졌던 때와 은행 전망의 적중</summary><div class="sn-k"><ul class="sn-f" id="sn-f"></ul></div></details>
<details class="pdet"><summary>은행 전망과 계산 방법</summary><div class="sn-k" id="sn-k"></div></details>`;
      const el = $('#sn-chart'), mv = (e) => { if (!G) return; const r = el.getBoundingClientRect(); tip(Math.max(0, Math.min(G.n - 1, Math.round((e.clientX - r.left - G.L) / (G.W - G.L - G.R) * (G.n - 1))))); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerdown', mv); el.addEventListener('pointerleave', () => G && tip(-1));
      new ResizeObserver(() => { if (!G || Math.round(el.clientWidth) !== G.W) chart(); }).observe(el);
    }
    box.hidden = false;
    $('#sn-old').hidden = !old; if (old) $('#sn-old').textContent = `가정과 은행 전망이 ${A.asof} 기준이라 오래됐어요.`;
    $('#sn-rows').innerHTML = `<div class="sn-hd"><span>가정</span><span>환율 범위</span><span>1년 안에 이만큼 움직인 적</span></div>${row(u)}<div class="sn-now">지금 <b class="num">${won(now())}원</b></div>${dn.map(row).join('')}`;
    $('#sn-d').innerHTML = A.list.map(detail).join(''); $('#sn-w').innerHTML = reasons(); $('#sn-g').innerHTML = signs(); $('#sn-f').innerHTML = facts();
    $('#sn-k').innerHTML = `<div><b>2027년 말 1 NZ달러</b><ul>${A.banks.nu.map((b) => bank(b, (v) => `${v.toFixed(2)}달러`)).join('')}</ul></div><div><b>2027년 말 1달러</b><ul>${A.banks.uk.map((b) => bank(b, (v) => `${won(v)}원`)).join('')}</ul></div><div><b>뉴질랜드 기준금리를 어디까지 올릴까</b><ul>${A.banks.nz.map((b) => bank(b, (v) => `${v.toFixed(2)}%`)).join('')}</ul></div>
<p>환율 범위는 두 환율의 낮은 값끼리, 높은 값끼리 곱했어요. ‘1년 안에 이만큼 움직인 적’은 ${H.from.slice(0, 4)}년부터 모든 날을 출발점으로 잡고, 그 뒤 1년 안에 범위의 가까운 끝까지 한 번이라도 움직인 비율이에요. 지나간 기록이라 앞으로의 확률은 아니에요. ‘이번처럼 빠르게 떨어진 적’은 반년 새 10% 넘게 내리고 1년 중 가장 낮은 5% 안에 든 때예요. ‘하락 이유’의 기준은 수출과 보유액은 상위 20%, 금리 차는 1%p예요. 아래 확률표는 최근 1년의 흔들림으로 계산한 6개월까지의 값이라 숫자가 달라요.</p>
<p class="hint">가정과 은행 전망 ${esc(A.asof)}, 환율 기록 ${esc(H.asof.d)}까지(미 연준 H.10과 ECB), 수출 ${esc(H.why.list[0].m)}, 외환보유액과 3개월 금리 ${esc(H.why.list[3].m)}까지(OECD·IMF, FRED).</p>`;
    chart();
  }

  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-sn]'); if (!t || !H) return;
    cur = t.dataset.sn; draw(); $(`[data-sn="${cur}"]`).focus({ preventScroll: true });
  });
  ['fx:send', 'fx:live', 'fx:data'].forEach((ev) => root.addEventListener(ev, draw));
  const q = `?t=${Math.floor(Date.now() / 36e5)}`, js = (u) => fetch(u + q).then((r) => (r.ok ? r.json() : null));
  Promise.all([js('notes/scenarios.json'), js('data/scenario.json')]).then(([a, h]) => { if (a && h && h.list) { A = a; H = h; draw(); } }).catch(() => { box.hidden = true; });
})(typeof window === 'undefined' ? globalThis : window);
if (typeof module !== 'undefined') module.exports = globalThis.FXScenario;
