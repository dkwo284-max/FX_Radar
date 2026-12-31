// 어느 통화로 들고 있을까: 종합 추천 + 둘씩 견준 게이지 6개 (전망 탭 맨 위). 점수는 scripts/usd_gauge.py 가 web/data/usd.json 에 적고, 여기서는 그리기와 '만약에'만 한다.
(function (root) {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clip = (v, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, v));
  // s = 게이지 아래 짧은 이름, cc = 금리를 말할 때의 나라, k = 시기 띠의 글자
  const C = {
    KRW: { ko: '원화', s: '원화', col: 'var(--c-krw)', cc: '한국이', c0: '한국', k: 'K', un: '원', pre: '', dp: 0 }, NZD: { ko: 'NZ달러', s: 'NZ', col: 'var(--c-nzd)', cc: '뉴질랜드가', c0: '뉴질랜드', k: 'N', un: '', pre: 'NZ$', dp: 2 },
    AUD: { ko: '호주달러', s: '호주', col: 'var(--ug-au)', cc: '호주가', c0: '호주', k: 'A', un: '', pre: 'A$', dp: 2 }, USD: { ko: '달러', s: '달러', col: 'var(--ug-us)', cc: '미국이', c0: '미국', k: 'U' },
  };
  const CS = Object.keys(C), P = {};
  // 점수가 − 면 lo, + 면 hi 통화 쪽. 환율은 hi 통화 1단위의 lo 통화 값
  CS.forEach((a, i) => CS.slice(i + 1).forEach((b) => { P[`${a}_${b}`] = { lo: a, hi: b, one: `1${C[b].ko}`, un: C[a].un, pre: C[a].pre, dp: C[a].dp }; }));
  const ko = (c, side) => C[P[c][side]].ko;
  const px = (c, v) => `${P[c].pre}${v.toLocaleString('ko-KR', { minimumFractionDigits: P[c].dp, maximumFractionDigits: P[c].dp })}${P[c].un}`;
  const sg = (v, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
  const zone = (s, e) => (s >= e ? 1 : s <= -e ? -1 : 0);

  // ── 만약에: 요인 하나를 바꿔 다시 더한다. 계산식은 파이썬의 f_* 와 같다 ──
  const WHAT = [['now', '지금 그대로'], ['fin', '금융위기가 오면'], ['war', '큰 전쟁이 나면'], ['cut', '미국만 1%p 내리면']];
  function parts(D, c, sc) {
    const p = D.pairs[c], w = D.weights, o = { ...p.parts };
    if (sc === 'fin' && 'stress' in o) o.stress = w.stress;
    if (sc === 'war' && 'war' in o) o.war = w.war;
    if (sc === 'cut' && P[c].hi === 'USD') o.rate = w.rate * clip((p.raw.gap - 1 - p.raw.gap_avg) / 2);
    return o;
  }
  const score = (o) => Math.round(Object.values(o).reduce((a, b) => a + b, 0));
  function verdict(D, c, s) {
    const z = zone(s, D.edge), k = P[c];
    if (!z) return { z, head: '비슷함', act: `${C[k.lo].ko}와 ${C[k.hi].ko} 중에는 어느 쪽도 뚜렷하지 않아요. 둘 사이에서는 지금 비중을 그대로 두는 쪽이에요.` };
    const a = C[z > 0 ? k.hi : k.lo].ko, b = C[z > 0 ? k.lo : k.hi].ko;
    return { z, head: a, act: `둘 중에는 ${a} 쪽이에요. 새로 옮긴다면 ${b}에서 ${a}로, 한 번에 말고 나눠서 옮기는 쪽이에요.` };
  }
  // 종합: 통화마다 나머지와 견준 점수의 평균(합은 늘 0). 파이썬 combine·top·tilt 와 같다
  function overall(D, sc) {
    const sco = {}, vs = {}, m = CS.length; CS.forEach((c) => { sco[c] = 0; vs[c] = { win: [], tie: [], lose: [] }; });
    Object.keys(P).forEach((c) => {
      const v = Object.values(parts(D, c, sc)).reduce((a, b) => a + b, 0), z = zone(Math.round(v), D.edge), { lo, hi } = P[c];
      sco[hi] += v / (m - 1); sco[lo] -= v / (m - 1);
      vs[hi][z > 0 ? 'win' : z < 0 ? 'lose' : 'tie'].push(lo); vs[lo][z < 0 ? 'win' : z > 0 ? 'lose' : 'tie'].push(hi);
    });
    const ord = CS.slice().sort((a, b) => sco[b] - sco[a]), w = ord.map((c) => Math.max(0, 1 / m + sco[c] / 200)), t = w.reduce((a, b) => a + b, 0), sh = {};
    // 5% 단위로 자르고, 남은 몫은 많이 잘린 순서대로(합 100)
    const u = w.map((x) => x / t * 20), f = u.map((x) => Math.floor(x + 1e-9)); let left = 20 - f.reduce((a, b) => a + b, 0);
    u.map((x, i) => [x - f[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => { if (left > 0) { f[i] += 1; left -= 1; } });
    ord.forEach((c, i) => { sh[c] = f[i] * 5; });
    return { sco, ord, sh, vs, top: sco[ord[0]] >= D.edge ? ord[0] : null };
  }
  function flipText(D, c) {
    const f = D.pairs[c].flip, z = zone(D.pairs[c].score, D.edge), a = [], H = ko(c, 'hi'), L = ko(c, 'lo');
    if (z !== 1 && f.hi) a.push(`${px(c, f.hi)} 아래면 ${H} 쪽`);
    if (z !== -1 && f.lo) a.push(`${px(c, f.lo)} 위면 ${L} 쪽`);
    if (z === 1 && f.hi) a.unshift(`${px(c, f.hi)} 위로 오르면 중간`);
    if (z === -1 && f.lo) a.unshift(`${px(c, f.lo)} 아래로 내려오면 중간`);
    return a.length ? `다른 요인이 그대로일 때 ${P[c].one}가 ${a.join(', ')}이에요.` : '';
  }
  root.FXUsd = { parts, score, verdict, flipText, zone, overall };
  if (typeof document === 'undefined') return;

  const $ = (s) => document.querySelector(s), box = $('#ug-panel'); if (!box) return;
  let D = null, cur = 'KRW_NZD', sc = 'now', rg = 'all';
  try { const v = localStorage.getItem('fx.ug'); if (P[v]) cur = v; } catch (e) { /* 저장 불가 */ }

  const css = document.createElement('style');
  css.textContent = `:is(#ug-panel,#lv-panel,#is-panel){--ug-us:#1c6b40;--ug-au:#e0a800}:root[data-theme="dark"] :is(#ug-panel,#lv-panel,#is-panel){--ug-us:#7fd6a2;--ug-au:#f2cf4a}@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) :is(#ug-panel,#lv-panel,#is-panel){--ug-us:#7fd6a2;--ug-au:#f2cf4a}}
.ug-two{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.ug-d{border:1px solid var(--line);border-radius:12px;padding:12px 10px;background:var(--surface);display:grid;gap:4px;text-align:center;align-content:start;justify-items:center;color:var(--ink);font-size:13px;line-height:1.45}
.ug-d[aria-pressed="true"]{border-color:var(--ink);box-shadow:inset 0 0 0 1px var(--ink)}
.ug-d svg{max-width:210px}.ug-d .t{word-break:keep-all;font-size:13px;min-height:3em;display:grid;align-content:center}.ug-d .v{font-size:18px;font-weight:700;line-height:1.3;letter-spacing:-.02em}.ug-d .n{font-family:var(--mono);font-size:15px}.ug-d .e{display:flex;justify-content:space-between;width:100%;max-width:210px;font-size:12px;color:var(--muted)}
.ug-all{border-radius:12px;background:var(--mid-bg);padding:14px;display:grid;gap:12px}.ug-all h3{margin:0;font-size:22px;line-height:1.3;letter-spacing:-.01em}.ug-all p{font-size:14px}.ug-all .ug-bar{background:var(--surface)}
.ug-sh{display:flex;gap:2px;height:30px;border-radius:8px;overflow:hidden}.ug-sh i{display:block;min-width:0}.ug-lb{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13.5px}.ug-lb i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px}.ug-lb b{font-family:var(--mono);font-weight:500}
#ug-panel svg text{font-family:var(--font);fill:var(--muted);font-size:12px}#ug-panel svg .big{fill:var(--ink);font-family:var(--mono);font-size:20px}
.ug-s h3{margin:0 0 6px;font-size:15px}.ug-s{border-top:1px solid var(--line);padding-top:12px;display:grid;gap:8px;min-width:0}.ug-s h3{margin:0}
.ug-w,#ug-ls,.ug-st{font-size:13.5px;display:grid}
.ug-b{display:grid;gap:10px}.ug-r{display:grid;grid-template-columns:minmax(0,1fr) 116px 40px;gap:2px 10px;align-items:center;font-size:13.5px}.ug-r small{grid-column:1/-1;color:var(--muted);font-size:12.5px}.ug-r>b{font-family:var(--mono);font-weight:500;text-align:right}
.ug-bar{position:relative;height:10px;border-radius:5px;background:var(--mid-bg)}.ug-bar::after{content:"";position:absolute;left:50%;top:-3px;bottom:-3px;width:1px;background:var(--muted)}
.ug-bar i{position:absolute;top:0;bottom:0}.ug-bar i.p{left:50%;border-radius:0 4px 4px 0}.ug-bar i.m{right:50%;border-radius:4px 0 0 4px}
.ug-ax{display:flex;justify-content:space-between;font-size:12px;color:var(--muted)}
.ug-k i{height:10px!important;width:10px!important;border-radius:3px!important}
.ug-ch{position:relative;touch-action:pan-y}.ug-tip{font-size:13px;min-height:1.5em}
.ug-z{display:grid;gap:6px}.ug-z>div{display:grid;grid-template-columns:96px minmax(0,1fr) 58px;gap:2px 10px;align-items:center;font-size:13.5px;padding:7px 9px;border-radius:9px;border:1px solid transparent}.ug-z>div.on{border-color:var(--ink)}.ug-z b{font-family:var(--mono);font-weight:500;text-align:right}.ug-z small{grid-column:1/-1;font-size:12.5px;color:var(--muted)}
.ug-more>summary{min-height:32px;align-content:center}@media (max-width:480px){.ug-more .ug-r small{min-height:3em}.ug-d{padding:8px 5px}.ug-d .v{font-size:16px}.ug-d .t{font-size:12.5px}.ug-two{gap:6px}.ug-all{padding:12px}.ug-all h3{margin:0;font-size:20px}}@media (max-width:400px){.ug-r{grid-template-columns:minmax(0,1fr) 92px 38px}.ug-z>div{grid-template-columns:84px minmax(0,1fr) 56px}#ug-sc button,#ug-rg button{padding:4px 10px}}`;
  document.head.append(css);

  const pt = (s, r) => { const a = Math.PI * (1 - (clip(s, -100, 100) + 100) / 200); return [100 + r * Math.cos(a), 92 - r * Math.sin(a)]; };
  const arc = (a, b, col) => { const [x1, y1] = pt(a, 76), [x2, y2] = pt(b, 76); return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)}A76 76 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${col}" stroke-width="16"/>`; };
  const needle = (s, ghost) => { const [x, y] = pt(s, 64); return `<path d="M100 92L${x.toFixed(1)} ${y.toFixed(1)}" stroke="var(--${ghost ? 'muted' : 'ink'})" stroke-width="${ghost ? 2 : 4}" ${ghost ? 'stroke-dasharray="3 4"' : ''} stroke-linecap="round"/>`; };
  const bar = (v, max, c, st) => `<span class="ug-bar"><i class="${v >= 0 ? 'p' : 'm'}" style="width:${Math.min(50, Math.abs(v) / max * 50).toFixed(1)}%;background:${c}${st || ''}"></i></span>`;
  const side = (c, v) => C[v >= 0 ? P[c].hi : P[c].lo].col;
  function dial(c) {
    const p = D.pairs[c], s = score(parts(D, c, sc)), v = verdict(D, c, s), e = D.edge, L = ko(c, 'lo'), H = ko(c, 'hi');
    return `<button type="button" class="ug-d" data-ug="${c}" aria-pressed="${c === cur}"><span class="t">${L} 대 ${H}</span>
<svg viewBox="0 0 200 102" role="img" aria-label="${L} 대 ${H} 게이지: 점수 ${s}, ${v.head}">${arc(-100, -e - 1.5, C[P[c].lo].col)}${arc(-e + 1.5, e - 1.5, 'var(--rt-c2)')}${arc(e + 1.5, 100, C[P[c].hi].col)}${s !== p.score ? needle(p.score, true) : ''}${needle(s)}<circle cx="100" cy="92" r="7" fill="var(--ink)"/></svg>
<span class="e"><span>${C[P[c].lo].s}</span><span>${C[P[c].hi].s}</span></span><span class="v">${v.head}</span><span class="n">${sg(s, 0)}</span></button>`;
  }

  // ── 종합 ──
  const names = (a) => a.map((c) => C[c].ko).join('·');
  function versus(v) {
    const a = []; if (v.win.length) a.push(`우세: ${names(v.win)}`); if (v.tie.length) a.push(`비슷: ${names(v.tie)}`); if (v.lose.length) a.push(`열세: ${names(v.lose)}`);
    return a.join(' / ');
  }
  function allHead(sc) {
    const o = overall(D, sc), [a, b] = o.ord, d = Math.round(o.sco[a]) - Math.round(o.sco[b]);
    return { o, head: o.top ? `지금은 ${C[o.top].ko} 비중을 늘리는 쪽` : '넷으로 고르게 나눠 두는 쪽', why: `1등 ${C[a].ko}, 2등 ${C[b].ko}(${d}점 차이)${d < 15 ? '. 차이가 작으니 둘을 함께 두는 것도 괜찮아요.' : '예요.'}` };
  }
  function overallBox() {
    const h = allHead(sc), o = h.o, now = overall(D, 'now');
    $('#ug-ah').innerHTML = stack(WHAT.map(([q]) => [q === sc, allHead(q).head])); $('#ug-aw').innerHTML = stack(WHAT.map(([q]) => [q === sc, allHead(q).why]));
    $('#ug-ab').innerHTML = o.ord.map((c) => `<div class="ug-r"><span>${C[c].ko}</span>${bar(o.sco[c], 100, C[c].col)}<b>${sg(o.sco[c], 0)}</b><small>${versus(o.vs[c])}</small></div>`).join('');
    $('#ug-sh').innerHTML = o.ord.map((c) => `<i style="flex:${o.sh[c]};background:${C[c].col}"></i>`).join('');
    $('#ug-sh').setAttribute('aria-label', o.ord.map((c) => `${C[c].ko} ${o.sh[c]}%`).join(', '));
    $('#ug-lb').innerHTML = o.ord.map((c) => `<span><i style="background:${C[c].col}"></i>${C[c].ko} <b>${o.sh[c]}%</b></span>`).join('');
    const st = D.all.study.all, y = D.all.wk.d0.slice(0, 4), mx = Math.max(5, ...CS.map((c) => (st[c] ? Math.abs(st[c].avg) : 0)));
    $('#ug-az').innerHTML = CS.filter((c) => st[c]).map((c) => `<div class="${c === now.top ? 'on' : ''}"><span>${C[c].ko} 1등</span>${bar(st[c].avg, mx, C[c].col, st[c].avg < 0 ? ';opacity:.55' : '')}<b>${sg(st[c].avg)}%</b><small>${c === now.top ? '<b style="font-family:inherit;color:var(--ink)">지금 여기</b> · ' : ''}1년 뒤 고르게 나눈 것보다 나았던 비율 ${st[c].win}% · 서로 떨어진 시기 ${st[c].spells}번</small></div>`).join('');
    $('#ug-an').textContent = `${y}년부터 견준 결과예요. 막대는 넷에 똑같이 나눠 둔 것보다 1년 뒤 평균 얼마나 나았는지예요. 예시 비중대로 늘 기울였다면 평균 ${sg(st.tilt.avg)}%, 나았던 비율 ${st.tilt.win}%라 효과가 크지는 않았어요.`;
    ribbon();
  }
  let RB = null;
  function ribbon() {
    const el = $('#ug-rb'), W = Math.round(el.clientWidth); if (!W) return;
    const w = D.all.wk, n = w.t.length, F = Object.fromEntries(CS.map((c) => [C[c].k, c])), x = (i) => i / n * W; let h = '', i0 = 0;
    for (let i = 1; i <= n; i++) if (w.t[i] !== w.t[i0]) { h += `<rect x="${x(i0).toFixed(1)}" y="0" width="${(x(i) - x(i0)).toFixed(1)}" height="22" fill="${F[w.t[i0]] ? C[F[w.t[i0]]].col : 'var(--line)'}"/>`; i0 = i; }
    const y0 = +w.d0.slice(0, 4), y1 = new Date(Date.parse(w.d0) + n * 6048e5).getUTCFullYear(), st = W < 500 ? 8 : 5; let t = '';
    for (let y = Math.ceil(y0 / st) * st; y <= y1; y += st) { const q = (Date.parse(`${y}-01-01`) - Date.parse(w.d0)) / 6048e5; if (x(q) > 16 && x(q) < W - 16) t += `<text x="${x(q).toFixed(1)}" y="38" text-anchor="middle">${y}</text>`; }
    el.innerHTML = `<svg viewBox="0 0 ${W} 42" height="42" role="img" aria-label="시기별 종합 1등 통화">${h}${t}<g id="ug-rx"></g></svg>`;
    RB = { W, n, F }; rtip(n - 1, true);
  }
  function rtip(i, rest) {
    const w = D.all.wk, c = RB.F[w.t[i]]; $('#ug-rt').textContent = `${ym(day(w, i))} · ${c ? `${C[c].ko} 쪽` : '고르게 나눠 두기'}`;
    $('#ug-rx').innerHTML = rest ? '' : `<path d="M${(i / RB.n * RB.W).toFixed(1)} -2V24" stroke="var(--ink)" stroke-width="2"/>`;
  }

  function scenario(cur, sc) {
    const p = D.pairs[cur], L = ko(cur, 'lo'), H = ko(cur, 'hi'), was = p.score, s = score(parts(D, cur, sc));
    const ev = (t) => { const a = p.ev[t]; return `석 달 뒤 ${H}가 오른 때는 ${a.m3.n}번 중 ${a.m3.up}번(평균 ${sg(a.m3.avg)}%), 1년 뒤에는 ${a.y1.n}번 중 ${a.y1.up}번(평균 ${sg(a.y1.avg)}%)`; };
    const mv = `점수 ${sg(was, 0)} → ${sg(s, 0)}. `;
    if (P[cur].hi !== 'USD') {
      if (sc === 'fin' || sc === 'war') return `점수는 그대로예요. 지난 ${sc === 'fin' ? '금융위기' : '전쟁'}에는 ${L}에 견줘 ${ev(sc)}이었어요. 사건 수가 적어 점수에는 넣지 않았어요.${sc === 'war' && P[cur].lo === 'KRW' ? ' 한국이 직접 휘말리면 원화가 훨씬 크게 떨어질 수 있어요.' : ''}`;
      if (sc === 'cut') return `점수는 그대로예요. 미국 금리만 바뀌면 ${L}와 ${H}의 금리 차이는 그대로예요.`;
    }
    if (sc === 'fin') {
      const { m3, y1 } = p.ev.fin, q = y1.up / y1.n;
      return `${mv}지난 금융위기에는 ${L}에 견줘 ${ev('fin')}이었어요. ${m3.up / m3.n > 0.6 ? '석 달은 달러가 버팀목이 된 편이지만' : '석 달 뒤도 뚜렷하지 않았고'} 1년 뒤에는 ${q > 0.6 ? '오른 때가 더 많았어요' : q < 0.4 ? '내린 때가 더 많았어요' : '반반이었어요'}. 그래서 점수는 조금만 움직여요. 대비라면 평소에 생활비 몇 달치를 달러로 두는 '보험' 쪽이에요.`;
    }
    if (sc === 'war') return `${mv}1990년 이후 전쟁 때는 ${L}에 견줘 ${ev('war')}이라 전쟁이라고 늘 달러가 오르지는 않았어요. 3차 세계대전은 지금 같은 환율 제도에서 겪은 적이 없어 견줄 자료가 없어요.${P[cur].lo === 'KRW' ? ' 한국이 직접 휘말리면 원화는 훨씬 크게 떨어질 수 있어요.' : ''}`;
    if (sc === 'cut') return `${mv}미국 금리만 1%p 내려가면 달러로 두는 이자 이점이 ${sg(p.raw.gap, 2)}%p에서 ${sg(p.raw.gap - 1, 2)}%p로 바뀌어 ${L} 쪽으로 움직여요.`;
    return `${P[cur].one} ${px(cur, p.last)}. ${verdict(D, cur, was).act} ${flipText(D, cur)}`;
  }

  // 고를 때 높이가 튀지 않게, 나올 수 있는 글을 한 칸에 겹쳐 두고 하나만 보인다
  const stack = (a) => a.map(([on, t]) => `<span${on ? '' : ' aria-hidden="true"'} style="grid-area:1/1${on ? '' : ';visibility:hidden'}">${esc(t)}</span>`).join('');

  function factors() {
    const p = D.pairs[cur], o = parts(D, cur, sc), r = p.raw, L = ko(cur, 'lo'), H = ko(cur, 'hi'), hc = C[P[cur].hi].cc, lc = C[P[cur].lo].c0;
    const gapA = (p.last / p.avg5 - 1) * 100, gapB = (p.last / p.avg10 - 1) * 100;
    const T = {
      price: [`${H} 값 수준`, `지금 ${px(cur, p.last)} · 5년 평균 ${px(cur, p.avg5)}보다 ${sg(gapA)}%, 10년 평균 ${px(cur, p.avg10)}보다 ${sg(gapB)}%`],
      rate: ['금리 차이', `3개월 금리는 ${hc} ${lc}보다 ${Math.abs(r.gap).toFixed(2)}%p ${r.gap >= 0 ? '높음' : '낮음'} · 지난 10년 평균은 ${sg(r.gap_avg, 2)}%p`],
      stress: ['금융시장 긴장', `시카고 연은 지수 ${sg(r.nfci, 2)} · 0보다 낮으면 평소보다 느슨함`],
      war: ['전쟁 위험', `지정학 위험 지수 30일 평균 ${Math.round(r.gpr)} · 1985~2019년 평균이 100`],
    };
    return Object.keys(T).map((q) => (q in o ? `<div class="ug-r"><span>${T[q][0]}${sc !== 'now' && Math.abs(o[q] - p.parts[q]) > 0.05 ? ' (가정)' : ''}</span>${bar(o[q], 50, side(cur, o[q]))}<b>${sg(o[q], 0)}</b><small>${T[q][1]}</small></div>` : `<div class="ug-r"><span>${T[q][0]}</span><span class="ug-bar"></span><b>없음</b><small>견줄 사건 수가 적어 달러가 낀 짝에만 넣음</small></div>`)).join('') + `<div class="ug-ax"><span>◀ ${L} 쪽</span><span>${H} 쪽 ▶</span></div>`;
  }

  // ── 시기별 그래프 ──
  const day = (w, i) => new Date(Date.parse(w.d0) + i * 6048e5).toISOString().slice(0, 10);
  const ym = (d) => `${d.slice(0, 4)}년 ${+d.slice(5, 7)}월`;
  const COL = (z) => (z ? C[z > 0 ? P[cur].hi : P[cur].lo].col : 'var(--rt-c2)');
  let G = null;
  function chart() {
    const el = $('#ug-chart'); if (!el || !D) return; const W = Math.round(el.clientWidth); if (!W) return;
    const w = D.pairs[cur].wk, n = w.r.length, a = Math.max(0, rg === 'all' ? 0 : n - rg * 52), m = n - a, H = 210, L = 4, R = 46, T = 10, B = 40;
    const v = w.r.slice(a), lo = Math.min(...v), hi = Math.max(...v), pad = (hi - lo) * 0.06 || 1, y = (x) => T + (hi + pad - x) / (hi - lo + 2 * pad) * (H - T - B), x = (i) => L + i / (m - 1) * (W - L - R);
    const bw = (W - L - R) / (m - 1); let z0 = null, i0 = 0, band = '';
    const flush = (i) => { if (z0 === null) return; const x1 = x(i0), x2 = Math.min(W - R, x(Math.min(i, m - 1))); if (z0) band += `<rect x="${x1.toFixed(1)}" y="${T}" width="${Math.max(0.5, x2 - x1).toFixed(1)}" height="${H - T - B}" fill="${COL(z0)}" opacity=".16"/>`; band += `<rect x="${x1.toFixed(1)}" y="${H - B + 5}" width="${Math.max(0.5, x2 - x1).toFixed(1)}" height="9" fill="${COL(z0)}"/>`; };
    for (let i = 0; i < m; i++) { const s = w.s[a + i], z = s == null ? null : zone(s, D.edge); if (z !== z0) { flush(i); z0 = z; i0 = i; } } flush(m - 1);
    const step = (hi - lo) / 3, mg = Math.pow(10, Math.floor(Math.log10(step))), st = [1, 2, 5, 10].map((q) => q * mg).find((q) => q >= step * 0.9) || step;
    let gr = ''; for (let q = Math.ceil(lo / st) * st; q <= hi; q += st) gr += `<path d="M${L} ${y(q).toFixed(1)}H${W - R}" stroke="var(--line)"/><text x="${W - R + 5}" y="${(y(q) + 4).toFixed(1)}">${P[cur].lo === 'KRW' ? Math.round(q).toLocaleString('ko-KR') : q.toFixed(st < 0.1 ? 2 : 1)}</text>`;
    const y0 = +day(w, a).slice(0, 4), y1 = +day(w, n - 1).slice(0, 4), ys = Math.max(1, Math.ceil((y1 - y0) / (W < 500 ? 5 : 8))); let xt = '';
    for (let q = y0 + 1; q <= y1; q += ys) { const xx = x((Date.parse(`${q}-01-01`) - Date.parse(day(w, a))) / 6048e5); if (xx > 14 && xx < W - R - 12) xt += `<text x="${xx.toFixed(1)}" y="${H - 6}" text-anchor="middle">${q}</text>`; }
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${P[cur].one}의 ${ko(cur, 'lo')} 값과 시기별 게이지 구간">${band}${gr}<path d="${v.map((q, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(q).toFixed(1)}`).join('')}" fill="none" stroke="var(--ink)" stroke-width="1.8" stroke-linejoin="round"/>${xt}<g id="ug-x"></g></svg>`;
    G = { a, m, x, y, w, L, R, W, H, B, T }; tip(m - 1, true);
  }
  function tip(i, rest) {
    if (!G) return; const { a, w, x, y } = G, j = a + i, d = day(w, j), s = w.s[j], v = s == null ? '점수 없음' : `점수 ${sg(s, 0)}, ${s >= D.edge || s <= -D.edge ? `${verdict(D, cur, s).head} 쪽` : '중간'}`;
    const ev = D.events.filter((e) => Math.abs(Date.parse(e.d) - Date.parse(d)) < (G.m > 800 ? 45 : 12) * 864e5).map((e) => e.name)[0];
    $('#ug-tip').textContent = `${ym(d)} · ${P[cur].one} ${px(cur, w.r[j])} · ${v}${ev && !rest ? ` · ${ev}` : ''}`;
    $('#ug-x').innerHTML = `${rest ? '' : `<path d="M${x(i).toFixed(1)} ${G.T}V${G.H - G.B}" stroke="var(--muted)"/>`}<circle cx="${x(i).toFixed(1)}" cy="${y(w.r[j]).toFixed(1)}" r="4" fill="var(--ink)" stroke="var(--surface)" stroke-width="2"/>`;
  }

  // ── 과거 성적 ──
  function record() {
    const st = D.pairs[cur].study.all, L = ko(cur, 'lo'), H = ko(cur, 'hi'), now = zone(D.pairs[cur].score, D.edge), mx = Math.max(...['hi', 'mid', 'lo'].map((q) => (st[q] ? Math.abs(st[q].avg) : 0)), 5);
    return [['hi', 1, `${H} 쪽`], ['mid', 0, '중간'], ['lo', -1, `${L} 쪽`]].map(([q, z, l]) => { const a = st[q]; return a ? `<div class="${z === now ? 'on' : ''}"><span>${l}</span>${bar(a.avg, mx, side(cur, a.avg))}<b>${sg(a.avg)}%</b><small>${z === now ? '<b style="font-family:inherit;color:var(--ink)">지금 여기</b> · ' : ''}1년 뒤 ${H}가 나았던 비율 ${a.win}% · 서로 떨어진 시기 ${a.spells}번</small></div>` : ''; }).join('');
  }
  function lesson(cur) {
    const p = D.pairs[cur], a = p.study.all, k = ko(cur, 'lo'), H = ko(cur, 'hi');
    const lo = a.lo && a.lo.win <= 40 && a.lo.avg < -2, us = a.hi && a.hi.win >= 60 && a.hi.avg > 0;
    const t = lo && us ? '양쪽 모두 맞는 편이었어요.' : lo ? `'${k} 쪽'일 때는 맞는 편이었고, '${H} 쪽'일 때는 맞았다고 하기 어려워요.` : us ? `'${H} 쪽'일 때는 맞는 편이었고, '${k} 쪽'일 때는 맞았다고 하기 어려워요.` : '어느 쪽도 뚜렷하게 맞았다고 하기 어려워요. 결정의 근거보다는 지금 위치를 보는 참고로만 쓰세요.';
    return `${k} 대 ${H} 게이지는 ${p.wk.d0.slice(0, 4)}년부터 견줘 보니 ${t}`;
  }
  const cell = (v) => (v == null ? '<td class="r">아직</td>' : `<td class="r num">${sg(v)}%</td>`);
  function tables() {
    const st = D.pairs[cur].study, L = ko(cur, 'lo'), H = ko(cur, 'hi'), y = D.pairs[cur].wk.d0.slice(0, 4), f = (a) => (a ? `<td class="r num">${sg(a.avg)}% / ${a.win}%</td>` : '<td class="r">없음</td>');
    const era = [['all', '전체'], ['a', `${y}~2004`], ['b', '2005~2014'], ['c', '2015~']].map(([q, l]) => `<tr><td>${l}</td>${f(st[q].hi)}${f(st[q].mid)}${f(st[q].lo)}</tr>`).join('');
    const ev = D.events.filter((e) => e[cur]).slice().reverse().map((e) => `<tr><td>${e.d.slice(0, 7).replace('-', '.')}</td><td>${esc(e.name)} <small>${e.kind === 'fin' ? '금융위기' : '전쟁'}</small></td>${e[cur].map(cell).join('')}</tr>`).join('');
    return `<details class="pdet"><summary>시기를 나눠 보기 (표)</summary><div class="tbl"><table><thead><tr><th>기간</th><th class="r">${H} 쪽일 때</th><th class="r">중간</th><th class="r">${L} 쪽일 때</th></tr></thead><tbody>${era}</tbody></table></div><p class="hint">1년 뒤 ${H}가 ${L}보다 평균 얼마나 나았나 / 나았던 비율. 환율에 3개월 금리 차이를 더했고 환전 비용과 세금은 뺐어요.</p></details>
<details class="pdet"><summary>큰 사건 때 ${H}는 어떻게 움직였나 (표)</summary><div class="tbl"><table><thead><tr><th>때</th><th>사건</th><th class="r">1개월</th><th class="r">3개월</th><th class="r">6개월</th><th class="r">1년</th></tr></thead><tbody>${ev}</tbody></table></div><p class="hint">사건 직전 거래일부터 ${P[cur].one}의 ${L} 값이 바뀐 폭. ＋면 ${H}가 오른 것이에요.</p></details>`;
  }

  function draw() {
    if (!D) return; box.hidden = false; const L = ko(cur, 'lo'), H = ko(cur, 'hi');
    if (!$('#ug-dials')) {
      box.innerHTML = `<h2>어느 통화로 들고 있을까</h2><p class="hint">송금할 때가 아니라 <b>여윳돈을 원화·NZ달러·호주달러·달러 중 무엇으로 둘지</b> 보는 눈금이에요. 1년 안에 쓸 돈은 쓸 나라의 통화로 먼저 빼 두고, 남는 돈에만 보세요.</p>
<div class="seg" id="ug-sc" role="group" aria-label="만약에"></div>
<div class="ug-all"><div><span class="hint">넷을 종합하면</span><h3 class="ug-st" id="ug-ah" aria-live="polite"></h3></div><p class="ug-st" id="ug-aw"></p><div class="ug-b" id="ug-ab"></div>
<div style="display:grid;gap:6px"><span class="hint">기울인 비중 예시 (똑같이 넷으로 나눈 데서 점수만큼)</span><div class="ug-sh" id="ug-sh" role="img"></div><div class="ug-lb" id="ug-lb"></div></div></div>
<div class="ug-s"><h3>시기별 종합 추천</h3><p class="ug-tip num" id="ug-rt"></p><div class="ug-ch" id="ug-rb"></div><div class="ug-lb">${CS.map((c) => `<span><i style="background:${C[c].col}"></i>${C[c].ko}</span>`).join('')}<span><i style="background:var(--line)"></i>고르게 나눠 두기</span></div>
<div class="ug-z" id="ug-az"></div><p class="hint" id="ug-an"></p></div>
<div class="ug-s"><h3>둘씩 견주면</h3><p class="hint">게이지를 누르면 아래 근거가 그 짝으로 바뀌어요.</p><div class="ug-two" id="ug-dials"></div><p class="ug-w" id="ug-w" aria-live="polite"></p></div>
<details class="pdet ug-more" id="ug-more"><summary id="ug-ms"></summary><div style="display:grid;gap:14px;padding-top:12px">
<div class="ug-s" style="border:0;padding:0"><h3 id="ug-h1"></h3><div class="ug-b" id="ug-f"></div></div>
<div class="ug-s"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center"><h3 id="ug-h2"></h3><div class="seg" id="ug-rg" role="group" aria-label="기간"></div></div><p class="ug-tip num" id="ug-tip"></p><div class="ug-ch" id="ug-chart"></div><div class="legend ug-k" id="ug-lg"></div></div>
<div class="ug-s"><h3 id="ug-h3"></h3><p id="ug-ls"></p><div class="ug-z" id="ug-z"></div><p class="hint">막대는 1년 뒤 평균 어느 쪽이 얼마나 나았는지예요. 떨어진 시기가 몇 번 안 되니 숫자를 확률로 읽지는 마세요.</p><div id="ug-t" style="display:grid;gap:8px"></div></div></div></details>
<div class="hm-go"><button type="button" data-ug-bank>달러를 두는 곳과 이자 비교</button></div><p class="hint" id="ug-src"></p>`;
      const el = $('#ug-chart'), mv = (e) => { if (!G) return; const r = el.getBoundingClientRect(); tip(Math.max(0, Math.min(G.m - 1, Math.round((e.clientX - r.left - G.L) / (G.W - G.L - G.R) * (G.m - 1)))), false); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerdown', mv); el.addEventListener('pointerleave', () => G && tip(G.m - 1, true));
      const rb = $('#ug-rb'), rm = (e) => { if (!RB) return; const q = rb.getBoundingClientRect(); rtip(Math.max(0, Math.min(RB.n - 1, Math.floor((e.clientX - q.left) / RB.W * RB.n))), false); };
      rb.addEventListener('pointermove', rm); rb.addEventListener('pointerdown', rm); rb.addEventListener('pointerleave', () => RB && rtip(RB.n - 1, true));
      new ResizeObserver(() => { if (!RB || Math.round(rb.clientWidth) !== RB.W) ribbon(); }).observe(rb);
      new ResizeObserver(() => { if (!G || Math.round(el.clientWidth) !== G.W) chart(); }).observe(el);
    }
    const seg = (a, on, at) => a.map(([v, l]) => `<button type="button" ${at}="${v}" aria-pressed="${v === on}">${l}</button>`).join('');
    $('#ug-sc').innerHTML = seg(WHAT, sc, 'data-ugs'); $('#ug-rg').innerHTML = seg([['all', '전체'], ['10', '10년'], ['3', '3년']], rg, 'data-ugr');
    overallBox(); $('#ug-dials').innerHTML = Object.keys(P).map(dial).join(''); $('#ug-w').innerHTML = stack(Object.keys(P).flatMap((c) => WHAT.map(([q]) => [c === cur && q === sc, scenario(c, q)])));
    $('#ug-ms').textContent = `${L} 대 ${H} 근거 보기: 요인·시기·과거 성적`; $('#ug-h1').textContent = `왜 이 점수인가: ${L} 대 ${H}`; $('#ug-f').innerHTML = factors();
    $('#ug-h2').textContent = `언제 ${H}, 언제 ${L}였나`;
    $('#ug-lg').innerHTML = [[1, `${H} 쪽`], [0, '중간'], [-1, `${L} 쪽`]].map(([z, l]) => `<span><i style="background:${COL(z)}"></i>${l}</span>`).join('') + `<span>선 = ${P[cur].one}의 ${L} 값</span>`;
    $('#ug-h3').textContent = `${L} 대 ${H} 게이지를 따랐다면`; $('#ug-ls').innerHTML = stack(Object.keys(P).map((c) => [c === cur, lesson(c)])); $('#ug-z').innerHTML = record(); $('#ug-t').innerHTML = tables(); chart();
    const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`, a = D.asof;
    $('#ug-src').innerHTML = `환율 ${md(D.pairs[cur].date)}, 금리 ${+a.rate.slice(5)}월, 금융시장 긴장 ${md(a.nfci)}, 전쟁 위험 ${md(a.gpr)}까지 반영. 무게는 환율 수준 50 · 금리 30 · 긴장 10 · 전쟁 10으로 정해 둔 것이고, 결과에 맞춰 고른 값이 아니에요. 자료: <a href="https://fred.stlouisfed.org/series/DEXKOUS">미 연준 환율</a>·<a href="https://fred.stlouisfed.org/series/IR3TIB01USM156N">OECD 금리</a>·<a href="https://fred.stlouisfed.org/series/NFCI">시카고 연은</a>(FRED), <a href="https://www.matteoiacoviello.com/gpr.htm">Caldara·Iacoviello 지정학 위험 지수</a>. 투자 조언이 아니라 참고 자료예요.`;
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
