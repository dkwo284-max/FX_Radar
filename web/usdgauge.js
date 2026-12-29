// 달러로 둘까, 원화·NZ달러로 둘까 (전망 탭 맨 위). 점수는 scripts/usd_gauge.py 가 web/data/usd.json 에 적고, 여기서는 그리기와 '만약에'만 한다.
(function (root) {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clip = (v, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, v));
  const P = { KRW: { ko: '원화', un: '원', pre: '', dp: 0 }, NZD: { ko: 'NZ달러', un: '', pre: 'NZ$', dp: 2 } };
  const px = (c, v) => `${P[c].pre}${v.toLocaleString('ko-KR', { minimumFractionDigits: P[c].dp, maximumFractionDigits: P[c].dp })}${P[c].un}`;
  const sg = (v, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
  const zone = (s, e) => (s >= e ? 1 : s <= -e ? -1 : 0);

  // ── 만약에: 요인 하나를 바꿔 다시 더한다. 계산식은 파이썬의 f_* 와 같다 ──
  const WHAT = [['now', '지금 그대로'], ['fin', '금융위기가 오면'], ['war', '큰 전쟁이 나면'], ['cut', '미국만 1%p 내리면']];
  function parts(D, c, sc) {
    const p = D.pairs[c], w = D.weights, o = { ...p.parts };
    if (sc === 'fin') o.stress = w.stress;
    if (sc === 'war') o.war = w.war;
    if (sc === 'cut') o.rate = w.rate * clip((p.raw.gap - 1 - p.raw.gap_avg) / 2);
    return o;
  }
  const score = (o) => Math.round(Object.values(o).reduce((a, b) => a + b, 0));
  function verdict(D, c, s) {
    const z = zone(s, D.edge), k = P[c].ko;
    if (z === 1) return { z, head: '달러 보유 쪽', act: `${k} 여윳돈을 나눠서 달러로 바꿔 두는 쪽이에요.` };
    if (z === -1) return { z, head: `${k} 보유 쪽`, act: `달러를 새로 사기보다 ${k}로 두는 쪽이에요.` };
    return { z, head: '어느 쪽도 아님', act: '한쪽으로 몰지 말고 지금 비중을 그대로 두는 쪽이에요.' };
  }
  function flipText(D, c) {
    const f = D.pairs[c].flip, z = zone(D.pairs[c].score, D.edge), a = [];
    if (z !== 1 && f.usd) a.push(`${px(c, f.usd)} 아래면 달러 쪽`);
    if (z !== -1 && f.loc) a.push(`${px(c, f.loc)} 위면 ${P[c].ko} 쪽`);
    if (z === 1 && f.usd) a.push(`${px(c, f.usd)} 위로 오르면 중간`);
    if (z === -1 && f.loc) a.push(`${px(c, f.loc)} 아래로 내려오면 중간`);
    return a.join(' · ');
  }
  root.FXUsd = { parts, score, verdict, flipText, zone };
  if (typeof document === 'undefined') return;

  const $ = (s) => document.querySelector(s), box = $('#ug-panel'); if (!box) return;
  let D = null, cur = 'KRW', sc = 'now', rg = 'all';
  try { const v = localStorage.getItem('fx.ug'); if (P[v]) cur = v; } catch (e) { /* 저장 불가 */ }

  const css = document.createElement('style');
  css.textContent = `#ug-panel{--us:var(--accent);--lo:var(--c-krw)}
.ug-two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.ug-d{border:1px solid var(--line);border-radius:12px;padding:12px 10px;background:var(--surface);display:grid;gap:4px;text-align:center;align-content:start;justify-items:center;color:var(--ink);font-size:13px;line-height:1.45}
.ug-d[aria-pressed="true"]{border-color:var(--ink);box-shadow:inset 0 0 0 1px var(--ink)}
.ug-d svg{max-width:230px}.ug-d .t{font-size:13.5px}.ug-d .v{font-size:19px;font-weight:700;line-height:1.3;letter-spacing:-.01em}.ug-d .a{min-height:4.4em}.ug-d .f{color:var(--muted);font-size:12.5px;min-height:3em}
#ug-panel svg text{font-family:var(--font);fill:var(--muted);font-size:12px}#ug-panel svg .big{fill:var(--ink);font-family:var(--mono);font-size:20px}
.ug-s h3{margin:0 0 6px;font-size:15px}.ug-s{border-top:1px solid var(--line);padding-top:12px;display:grid;gap:8px;min-width:0}.ug-s h3{margin:0}
.ug-w,#ug-ls{font-size:13.5px;display:grid}
.ug-b{display:grid;gap:10px}.ug-r{display:grid;grid-template-columns:minmax(0,1fr) 116px 40px;gap:2px 10px;align-items:center;font-size:13.5px}.ug-r small{grid-column:1/-1;color:var(--muted);font-size:12.5px}.ug-r>b{font-family:var(--mono);font-weight:500;text-align:right}
.ug-bar{position:relative;height:10px;border-radius:5px;background:var(--mid-bg)}.ug-bar::after{content:"";position:absolute;left:50%;top:-3px;bottom:-3px;width:1px;background:var(--muted)}
.ug-bar i{position:absolute;top:0;bottom:0}.ug-bar i.p{left:50%;background:var(--us);border-radius:0 4px 4px 0}.ug-bar i.m{right:50%;background:var(--lo);border-radius:4px 0 0 4px}
.ug-ax{display:flex;justify-content:space-between;font-size:12px;color:var(--muted)}
.ug-k i{height:10px!important;width:10px!important;border-radius:3px!important}
.ug-ch{position:relative;touch-action:pan-y}.ug-tip{font-size:13px;min-height:1.5em}
.ug-z{display:grid;gap:6px}.ug-z>div{display:grid;grid-template-columns:96px minmax(0,1fr) 58px;gap:2px 10px;align-items:center;font-size:13.5px;padding:7px 9px;border-radius:9px;border:1px solid transparent}.ug-z>div.on{border-color:var(--ink)}.ug-z b{font-family:var(--mono);font-weight:500;text-align:right}.ug-z small{grid-column:1/-1;font-size:12.5px;color:var(--muted)}
@media (max-width:400px){.ug-d{padding:10px 6px}.ug-d .v{font-size:17px}.ug-r{grid-template-columns:minmax(0,1fr) 92px 38px}.ug-z>div{grid-template-columns:84px minmax(0,1fr) 56px}#ug-sc button,#ug-rg button{padding:4px 10px}}`;
  document.head.append(css);

  const pt = (s, r) => { const a = Math.PI * (1 - (clip(s, -100, 100) + 100) / 200); return [100 + r * Math.cos(a), 92 - r * Math.sin(a)]; };
  const arc = (a, b, col) => { const [x1, y1] = pt(a, 76), [x2, y2] = pt(b, 76); return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)}A76 76 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${col}" stroke-width="16"/>`; };
  const needle = (s, ghost) => { const [x, y] = pt(s, 64); return `<path d="M100 92L${x.toFixed(1)} ${y.toFixed(1)}" stroke="var(--${ghost ? 'muted' : 'ink'})" stroke-width="${ghost ? 2 : 4}" ${ghost ? 'stroke-dasharray="3 4"' : ''} stroke-linecap="round"/>`; };
  function dial(c) {
    const p = D.pairs[c], s = score(parts(D, c, sc)), v = verdict(D, c, s), e = D.edge;
    return `<button type="button" class="ug-d" data-ug="${c}" aria-pressed="${c === cur}"><span class="t">${P[c].ko}와 달러 · 1달러 ${px(c, p.last)}</span>
<svg viewBox="0 0 200 126" role="img" aria-label="${P[c].ko} 게이지: 점수 ${s}, ${v.head}">${arc(-100, -e - 1.5, 'var(--lo)')}${arc(-e + 1.5, e - 1.5, 'var(--rt-c2)')}${arc(e + 1.5, 100, 'var(--us)')}${s !== p.score ? needle(p.score, true) : ''}${needle(s)}<circle cx="100" cy="92" r="6" fill="var(--ink)"/>
<text x="4" y="110">${P[c].ko}</text><text x="196" y="110" text-anchor="end">달러</text><text class="big" x="100" y="121" text-anchor="middle">${sg(s, 0)}</text></svg>
<span class="v">${v.head}</span><span class="a">${v.act}</span><span class="f">1달러가 ${flipText(D, c)}</span></button>`;
  }

  function scenario(cur, sc) {
    const p = D.pairs[cur], k = P[cur].ko, was = p.score, s = score(parts(D, cur, sc));
    const ev = (t) => { const a = p.ev[t]; return `석 달 뒤 달러가 오른 때는 ${a.m3.n}번 중 ${a.m3.up}번(평균 ${sg(a.m3.avg)}%), 1년 뒤에는 ${a.y1.n}번 중 ${a.y1.up}번(평균 ${sg(a.y1.avg)}%)`; };
    const mv = `점수 ${sg(was, 0)} → ${sg(s, 0)}. `;
    if (sc === 'fin') return `${mv}지난 금융위기에는 ${k}에 견줘 ${ev('fin')}이었어요. 석 달은 달러가 버팀목이었지만 1년 뒤에는 반반이라 점수는 조금만 움직여요. 대비라면 평소에 생활비 몇 달치를 달러로 두는 '보험' 쪽이에요.`;
    if (sc === 'war') return `${mv}1990년 이후 전쟁 때는 ${k}에 견줘 ${ev('war')}이라 전쟁이라고 늘 달러가 오르지는 않았어요. 3차 세계대전은 지금 같은 환율 제도에서 겪은 적이 없어 견줄 자료가 없어요.${cur === 'KRW' ? ' 한국이 직접 휘말리면 원화는 훨씬 크게 떨어질 수 있어요.' : ''}`;
    if (sc === 'cut') return `${mv}미국 금리만 1%p 내려가면 달러로 두는 이자 이점이 ${sg(p.raw.gap, 2)}%p에서 ${sg(p.raw.gap - 1, 2)}%p로 바뀌어 ${k} 쪽으로 움직여요.`;
    return `점수는 −100(${k}) ~ +100(달러)이고 ±${D.edge}를 넘을 때만 한쪽을 권해요. 위 단추로 '그 일이 생기면' 바늘이 얼마나 움직이는지 볼 수 있어요.`;
  }

  // 고를 때 높이가 튀지 않게, 나올 수 있는 글을 한 칸에 겹쳐 두고 하나만 보인다
  const stack = (a) => a.map(([on, t]) => `<span${on ? '' : ' aria-hidden="true"'} style="grid-area:1/1${on ? '' : ';visibility:hidden'}">${esc(t)}</span>`).join('');

  function factors() {
    const p = D.pairs[cur], o = parts(D, cur, sc), r = p.raw, k = P[cur].ko;
    const gapA = (p.last / p.avg5 - 1) * 100, gapB = (p.last / p.avg10 - 1) * 100;
    const T = {
      price: ['달러값 수준', `지금 ${px(cur, p.last)} · 5년 평균 ${px(cur, p.avg5)}보다 ${sg(gapA)}%, 10년 평균 ${px(cur, p.avg10)}보다 ${sg(gapB)}%`],
      rate: ['금리 차이', `3개월 금리가 미국이 ${sg(r.gap, 2)}%p ${r.gap >= 0 ? '높음' : '(낮음)'} · 지난 10년 평균은 ${sg(r.gap_avg, 2)}%p`],
      stress: ['금융시장 긴장', `시카고 연은 지수 ${sg(r.nfci, 2)} · 0보다 낮으면 평소보다 느슨함`],
      war: ['전쟁 위험', `지정학 위험 지수 30일 평균 ${Math.round(r.gpr)} · 1985~2019년 평균이 100`],
    };
    return Object.keys(D.weights).map((q) => { const v = o[q], w = Math.min(50, Math.abs(v)); return `<div class="ug-r"><span>${T[q][0]}${sc !== 'now' && Math.abs(v - p.parts[q]) > 0.05 ? ' (가정)' : ''}</span><span class="ug-bar"><i class="${v >= 0 ? 'p' : 'm'}" style="width:${w.toFixed(1)}%"></i></span><b>${sg(v, 0)}</b><small>${T[q][1]}</small></div>`; }).join('') + `<div class="ug-ax"><span>◀ ${k} 쪽</span><span>달러 쪽 ▶</span></div>`;
  }

  // ── 시기별 그래프 ──
  const day = (w, i) => new Date(Date.parse(w.d0) + i * 6048e5).toISOString().slice(0, 10);
  const ym = (d) => `${d.slice(0, 4)}년 ${+d.slice(5, 7)}월`;
  const COL = { 1: 'var(--us)', 0: 'var(--rt-c2)', '-1': 'var(--lo)' };
  let G = null;
  function chart() {
    const el = $('#ug-chart'); if (!el || !D) return; const W = Math.round(el.clientWidth); if (!W) return;
    const w = D.pairs[cur].wk, n = w.r.length, a = Math.max(0, rg === 'all' ? 0 : n - rg * 52), m = n - a, H = 210, L = 4, R = 46, T = 10, B = 40;
    const v = w.r.slice(a), lo = Math.min(...v), hi = Math.max(...v), pad = (hi - lo) * 0.06 || 1, y = (x) => T + (hi + pad - x) / (hi - lo + 2 * pad) * (H - T - B), x = (i) => L + i / (m - 1) * (W - L - R);
    const bw = (W - L - R) / (m - 1); let z0 = null, i0 = 0, band = '';
    const flush = (i) => { if (z0 === null) return; const x1 = x(i0), x2 = Math.min(W - R, x(Math.min(i, m - 1))); if (z0) band += `<rect x="${x1.toFixed(1)}" y="${T}" width="${Math.max(0.5, x2 - x1).toFixed(1)}" height="${H - T - B}" fill="${COL[z0]}" opacity=".16"/>`; band += `<rect x="${x1.toFixed(1)}" y="${H - B + 5}" width="${Math.max(0.5, x2 - x1).toFixed(1)}" height="9" fill="${COL[z0]}"/>`; };
    for (let i = 0; i < m; i++) { const s = w.s[a + i], z = s == null ? null : zone(s, D.edge); if (z !== z0) { flush(i); z0 = z; i0 = i; } } flush(m - 1);
    const step = (hi - lo) / 3, mg = Math.pow(10, Math.floor(Math.log10(step))), st = [1, 2, 5, 10].map((q) => q * mg).find((q) => q >= step * 0.9) || step;
    let gr = ''; for (let q = Math.ceil(lo / st) * st; q <= hi; q += st) gr += `<path d="M${L} ${y(q).toFixed(1)}H${W - R}" stroke="var(--line)"/><text x="${W - R + 5}" y="${(y(q) + 4).toFixed(1)}">${cur === 'KRW' ? Math.round(q).toLocaleString('ko-KR') : q.toFixed(st < 0.1 ? 2 : 1)}</text>`;
    const y0 = +day(w, a).slice(0, 4), y1 = +day(w, n - 1).slice(0, 4), ys = Math.max(1, Math.ceil((y1 - y0) / (W < 500 ? 5 : 8))); let xt = '';
    for (let q = y0 + 1; q <= y1; q += ys) { const xx = x((Date.parse(`${q}-01-01`) - Date.parse(day(w, a))) / 6048e5); if (xx > 14 && xx < W - R - 12) xt += `<text x="${xx.toFixed(1)}" y="${H - 6}" text-anchor="middle">${q}</text>`; }
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="1달러의 ${P[cur].ko} 값과 시기별 게이지 구간">${band}${gr}<path d="${v.map((q, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(q).toFixed(1)}`).join('')}" fill="none" stroke="var(--ink)" stroke-width="1.8" stroke-linejoin="round"/>${xt}<g id="ug-x"></g></svg>`;
    G = { a, m, x, y, w, L, R, W, H, B, T }; tip(m - 1, true);
  }
  function tip(i, rest) {
    if (!G) return; const { a, w, x, y } = G, j = a + i, d = day(w, j), s = w.s[j], v = s == null ? '점수 없음' : `점수 ${sg(s, 0)}, ${verdict(D, cur, s).head}`;
    const ev = D.events.filter((e) => Math.abs(Date.parse(e.d) - Date.parse(d)) < (G.m > 800 ? 45 : 12) * 864e5).map((e) => e.name)[0];
    $('#ug-tip').textContent = `${ym(d)} · 1달러 ${px(cur, w.r[j])} · ${v}${ev && !rest ? ` · ${ev}` : ''}`;
    $('#ug-x').innerHTML = `${rest ? '' : `<path d="M${x(i).toFixed(1)} ${G.T}V${G.H - G.B}" stroke="var(--muted)"/>`}<circle cx="${x(i).toFixed(1)}" cy="${y(w.r[j]).toFixed(1)}" r="4" fill="var(--ink)" stroke="var(--surface)" stroke-width="2"/>`;
  }

  // ── 과거 성적 ──
  function record() {
    const st = D.pairs[cur].study.all, k = P[cur].ko, now = zone(D.pairs[cur].score, D.edge), mx = Math.max(...['usd', 'mid', 'loc'].map((q) => (st[q] ? Math.abs(st[q].avg) : 0)), 5);
    return [['usd', 1, '달러 쪽'], ['mid', 0, '중간'], ['loc', -1, `${k} 쪽`]].map(([q, z, l]) => { const a = st[q]; return a ? `<div class="${z === now ? 'on' : ''}"><span>${l}</span><span class="ug-bar"><i class="${a.avg >= 0 ? 'p' : 'm'}" style="width:${(Math.abs(a.avg) / mx * 50).toFixed(1)}%"></i></span><b>${sg(a.avg)}%</b><small>${z === now ? '<b style="font-family:inherit;color:var(--ink)">지금 여기</b> · ' : ''}1년 뒤 달러가 나았던 비율 ${a.win}% · 서로 떨어진 시기 ${a.spells}번</small></div>` : ''; }).join('');
  }
  function lesson(cur) {
    const p = D.pairs[cur], a = p.study.all, k = P[cur].ko, L = a.loc, U = a.usd;
    const good = (q, up) => q && (up ? q.win >= 60 && q.avg > 0 : q.win <= 40 && q.avg < -2);
    const lo = good(L, false), us = good(U, true);
    const t = lo && us ? '양쪽 모두 맞는 편이었어요.' : lo ? `'${k} 쪽'일 때는 맞는 편이었고, '달러 쪽'일 때는 맞았다고 하기 어려워요.` : us ? `'달러 쪽'일 때는 맞는 편이었고, '${k} 쪽'일 때는 맞았다고 하기 어려워요.` : '어느 쪽도 뚜렷하게 맞았다고 하기 어려워요. 결정의 근거보다는 지금 위치를 보는 참고로만 쓰세요.';
    return `${k} 게이지는 ${p.wk.d0.slice(0, 4)}년부터 견줘 보니 ${t}`;
  }
  const cell = (v) => (v == null ? '<td class="r">아직</td>' : `<td class="r num">${sg(v)}%</td>`);
  function tables() {
    const st = D.pairs[cur].study, k = P[cur].ko, y = D.pairs[cur].wk.d0.slice(0, 4), f = (a) => (a ? `<td class="r num">${sg(a.avg)}% / ${a.win}%</td>` : '<td class="r">없음</td>');
    const era = [['all', '전체'], ['a', `${y}~2004`], ['b', '2005~2014'], ['c', '2015~']].map(([q, l]) => `<tr><td>${l}</td>${f(st[q].usd)}${f(st[q].mid)}${f(st[q].loc)}</tr>`).join('');
    const ev = D.events.filter((e) => e[cur]).slice().reverse().map((e) => `<tr><td>${e.d.slice(0, 7).replace('-', '.')}</td><td>${esc(e.name)} <small>${e.kind === 'fin' ? '금융위기' : '전쟁'}</small></td>${e[cur].map(cell).join('')}</tr>`).join('');
    return `<details class="pdet"><summary>시기를 나눠 보기 (표)</summary><div class="tbl"><table><thead><tr><th>기간</th><th class="r">달러 쪽일 때</th><th class="r">중간</th><th class="r">${k} 쪽일 때</th></tr></thead><tbody>${era}</tbody></table></div><p class="hint">1년 뒤 달러가 ${k}보다 평균 얼마나 나았나 / 나았던 비율. 환율에 3개월 금리 차이를 더했고 환전 비용과 세금은 뺐어요.</p></details>
<details class="pdet"><summary>큰 사건 때 달러는 어떻게 움직였나 (표)</summary><div class="tbl"><table><thead><tr><th>때</th><th>사건</th><th class="r">1개월</th><th class="r">3개월</th><th class="r">6개월</th><th class="r">1년</th></tr></thead><tbody>${ev}</tbody></table></div><p class="hint">사건 직전 거래일부터 1달러의 ${k} 값이 바뀐 폭. ＋면 달러가 오른 것이에요.</p></details>`;
  }

  function draw() {
    if (!D) return; box.hidden = false; const k = P[cur].ko;
    if (!$('#ug-dials')) {
      box.innerHTML = `<h2>달러로 둘까, 원화·NZ달러로 둘까</h2><p class="hint">송금할 때가 아니라 <b>여윳돈을 어느 통화로 들고 있을지</b>를 보는 눈금이에요. 게이지를 누르면 아래 근거가 그 통화로 바뀌어요.</p>
<div class="seg" id="ug-sc" role="group" aria-label="만약에"></div><div class="ug-two" id="ug-dials"></div><p class="ug-w" id="ug-w" aria-live="polite"></p>
<div class="ug-s"><h3 id="ug-h1"></h3><div class="ug-b" id="ug-f"></div></div>
<div class="ug-s"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center"><h3 id="ug-h2"></h3><div class="seg" id="ug-rg" role="group" aria-label="기간"></div></div><p class="ug-tip num" id="ug-tip"></p><div class="ug-ch" id="ug-chart"></div><div class="legend ug-k" id="ug-lg"></div></div>
<div class="ug-s"><h3>이 게이지를 따랐다면</h3><p id="ug-ls"></p><div class="ug-z" id="ug-z"></div><p class="hint">막대는 1년 뒤 달러가 나았던 폭(오른쪽)이나 못했던 폭(왼쪽)의 평균이에요. 떨어진 시기가 몇 번 안 되니 숫자를 확률로 읽지는 마세요.</p><div id="ug-t" style="display:grid;gap:8px"></div></div>
<div class="hm-go"><button type="button" data-ug-bank>달러를 두는 곳과 이자 비교</button></div><p class="hint" id="ug-src"></p>`;
      const el = $('#ug-chart'), mv = (e) => { if (!G) return; const r = el.getBoundingClientRect(); tip(Math.max(0, Math.min(G.m - 1, Math.round((e.clientX - r.left - G.L) / (G.W - G.L - G.R) * (G.m - 1)))), false); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerdown', mv); el.addEventListener('pointerleave', () => G && tip(G.m - 1, true));
      new ResizeObserver(() => { if (!G || Math.round(el.clientWidth) !== G.W) chart(); }).observe(el);
    }
    const seg = (a, on, at) => a.map(([v, l]) => `<button type="button" ${at}="${v}" aria-pressed="${v === on}">${l}</button>`).join('');
    $('#ug-sc').innerHTML = seg(WHAT, sc, 'data-ugs'); $('#ug-rg').innerHTML = seg([['all', '전체'], ['10', '10년'], ['3', '3년']], rg, 'data-ugr');
    $('#ug-dials').innerHTML = dial('KRW') + dial('NZD'); $('#ug-w').innerHTML = stack(Object.keys(P).flatMap((c) => WHAT.map(([q]) => [c === cur && q === sc, scenario(c, q)])));
    $('#ug-h1').textContent = `왜 이 점수인가: ${k}와 달러`; $('#ug-f').innerHTML = factors();
    $('#ug-h2').textContent = `언제 달러, 언제 ${k}였나`;
    $('#ug-lg').innerHTML = [[1, '달러 쪽'], [0, '중간'], [-1, `${k} 쪽`]].map(([z, l]) => `<span><i style="background:${COL[z]}"></i>${l}</span>`).join('') + `<span>선 = 1달러의 ${k} 값</span>`;
    $('#ug-ls').innerHTML = stack(Object.keys(P).map((c) => [c === cur, lesson(c)])); $('#ug-z').innerHTML = record(); $('#ug-t').innerHTML = tables(); chart();
    const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`, a = D.asof;
    $('#ug-src').innerHTML = `환율 ${md(D.pairs[cur].date)}, 금리 ${+a.rate.slice(5)}월, 금융시장 긴장 ${md(a.nfci)}, 전쟁 위험 ${md(a.gpr)}까지 반영. 무게는 달러값 50 · 금리 30 · 긴장 10 · 전쟁 10으로 정해 둔 것이고, 결과에 맞춰 고른 값이 아니에요. 자료: <a href="https://fred.stlouisfed.org/series/DEXKOUS">미 연준 환율</a>·<a href="https://fred.stlouisfed.org/series/IR3TIB01USM156N">OECD 금리</a>·<a href="https://fred.stlouisfed.org/series/NFCI">시카고 연은</a>(FRED), <a href="https://www.matteoiacoviello.com/gpr.htm">Caldara·Iacoviello 지정학 위험 지수</a>. 투자 조언이 아니라 참고 자료예요.`;
  }

  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-ug],[data-ugs],[data-ugr],[data-ug-bank],[data-ug-go]'); if (!t || !D) return;
    if (t.dataset.ug) { cur = t.dataset.ug; try { localStorage.setItem('fx.ug', cur); } catch (x) { /* 저장 불가 */ } draw(); const b = $(`[data-ug="${cur}"]`); if (b) b.focus({ preventScroll: true }); }
    else if (t.dataset.ugs) { sc = t.dataset.ugs; draw(); $(`[data-ugs="${sc}"]`).focus({ preventScroll: true }); }
    else if (t.dataset.ugr) { rg = t.dataset.ugr; draw(); $(`[data-ugr="${rg}"]`).focus({ preventScroll: true }); }
    else if (t.hasAttribute('data-ug-bank')) { location.hash = '#bank/usd'; root.scrollTo(0, 0); }
  });
  fetch(`data/usd.json?t=${Math.floor(Date.now() / 36e5)}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && j.pairs) { D = j; draw(); } }).catch(() => { box.hidden = true; });
})(typeof window === 'undefined' ? globalThis : window);
if (typeof module !== 'undefined') module.exports = globalThis.FXUsd;
