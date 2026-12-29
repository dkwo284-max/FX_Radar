// 한국 은행 비교 — 원화로 NZD 를 만들 때(환전·보관) / 뉴질랜드로 보낼 때(송금). AI 없음.
// 숫자는 data/kr-banks.json 만 씁니다(웹에서 찾은 공식 페이지·기사 값, status 로 확인 수준 표시).
// 시장 환율은 fx.json(ECB 기준): pairs.KRW.last = NZD 1 의 원화, pairs.USD.last = NZD 1 의 달러.
(function (root) {
  'use strict';

  // ── 계산(테스트 가능) ──
  /** 송금 금액(달러 환산) 구간에 맞는 한국 송금수수료(원). tiers = [[달러 상한|null, 원], ...] */
  function feeFor(tiers, usd) {
    if (typeof tiers === 'number') return tiers;
    for (const [lim, won] of tiers) if (lim == null || usd <= lim) return won;
    return tiers[tiers.length - 1][1];
  }
  /**
   * 원화 예산 krw(수수료 포함)으로 보냈을 때 뉴질랜드 계좌에 들어오는 NZD 와 비용 내역.
   * o = { r: NZD1의 원화, usdkrw, spread(%), pref(0~100 우대율), recv: {fee, free_under}, mid(NZ$), zeroSpread }
   */
  function quote(item, krw, o) {
    const usd = krw / o.usdkrw;
    const fee = feeFor(item.fee, usd), cable = item.cable || 0;
    const m = o.zeroSpread ? 0 : (o.spread / 100) * (1 - o.pref / 100);
    const send = Math.max(0, krw - fee - cable);
    const gross = send / (o.r * (1 + m));                       // 보낸 NZD(중개·수취 전)
    const rf = o.recv ? (o.recv.free_under && gross < o.recv.free_under ? 0 : o.recv.fee) : 0;
    const nzFee = Math.min(gross, rf + (o.mid || 0));
    const nzd = gross - nzFee;
    const parts = { margin: send - send / (1 + m), kr: krw - send, nz: nzFee * o.r };
    const cost = krw - nzd * o.r;
    return { nzd, cost, pct: krw > 0 ? (cost / krw) * 100 : 0, parts, fee, cable, m: m * 100 };
  }
  const api = { feeFor, quote };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.FXKrBanks = api;

  // ── 화면 ──
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const won = (v) => `${Math.round(v).toLocaleString('ko-KR')}원`;
  const nzd = (v) => `NZ$${Number(v).toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const nz0 = (v) => `NZ$${Math.round(v).toLocaleString('en-NZ')}`;
  const pc = (v, d = 2) => `${Number(v).toFixed(d)}%`;
  const ST = { ok: ['✓', '공식 확인'], srch: ['◑', '공식 안내(검색)'], mid: ['◐', '기사·2차 자료'], chk: ['?', '확인 필요'] };
  const chip = (s) => `<span class="kb-st ${esc(s)}" title="${esc(ST[s]?.[1] || '')}">${ST[s]?.[0] || ''} ${esc(ST[s]?.[1] || '')}</span>`;
  const fmtKo = (v) => (root.NumFmt && NumFmt.ko ? NumFmt.ko(v) : '');
  const parse = (s) => (root.NumFmt && NumFmt.parse ? NumFmt.parse(s) : Number(String(s).replace(/[^\d.]/g, '')));

  const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
  let K = null, FX = null, view = 'ex', amt = 10000000, pref = null, recvBank = 'Kiwibank', mounted = false;

  function rates() {
    const r = FX?.pairs?.KRW?.last, u = FX?.pairs?.USD?.last;
    return r && u ? { r, usdkrw: r / u, date: FX.pairs.KRW.date } : null;
  }
  const srcA = (i, j) => [i, j].filter((k) => k != null && K.sources[k]).map((k) => `<a href="${esc(K.sources[k].u)}" target="_blank" rel="noopener">[${k + 1}]</a>`).join(' ');
  /** 기한(until)이 지난 이벤트 가격은 '확인 필요'로 */
  const live = (x) => (x.until && x.until < today() ? { ...x, cost_pct: null, status: 'chk', note: `${x.until} 이벤트 기간이 끝났어요. 지금 우대율 확인 필요. ${x.note}` } : x);

  // ── 환전·보관 ──
  function exchangeView(R) {
    const E = K.exchange, per = E.per_krw;
    const rows = E.items.map(live).map((x) => ({ ...x, costWon: x.cost_pct == null ? null : (per * x.cost_pct) / 100, got: x.cost_pct == null ? null : per / (R.r * (1 + x.cost_pct / 100)) }));
    const known = rows.filter((x) => x.costWon != null).sort((a, b) => a.costWon - b.costWon);
    const best = known[0], worst = known[known.length - 1], max = worst.costWon || 1;
    const sorted = [...known, ...rows.filter((x) => x.costWon == null)];
    const bars = sorted.map((x) => {
      const w = x.costWon == null ? 0 : Math.max(0.6, (x.costWon / max) * 100);
      return `<div class="kb-row${x === best ? ' best' : ''}"><div class="kb-nm"><b>${esc(x.name)}</b><small>${esc(x.kind)}${x.until && x.cost_pct != null ? ` · ${esc(x.until.slice(5).replace('-', '.'))}까지` : ''} ${chip(x.status)}</small></div>
        <div class="kb-tr${x.costWon == null ? ' na' : ''}" title="${esc(x.note)}">${x.costWon == null ? '<em>우대율 확인 필요</em>' : `<i style="width:${w.toFixed(1)}%"></i>`}</div>
        <div class="kb-v">${x.costWon == null ? '—' : `<b>${won(x.costWon)}</b><small>${nzd(x.got)} 받음</small>`}</div>
        <div class="kb-note">${esc(x.note)} ${srcA(x.src, x.src2)}</div></div>`;
    }).join('');

    const Dp = K.deposit.items.slice().sort((a, b) => b.rate - a.rate), dmax = Math.max(...Dp.map((x) => x.rate));
    const bKr = Dp.find((x) => x.where === 'kr'), bNz = Dp.find((x) => x.where === 'nz');
    const base = 10000;   // NZ$1만 1년 이자 예시
    const dep = Dp.map((x) => `<div class="kb-row d"><div class="kb-nm"><b>${esc(x.name)}</b><small>${esc(x.term)} · ${esc(x.asof)} ${chip(x.status)}</small></div>
        <div class="kb-tr"><i class="${x.where}" style="width:${Math.max(0.8, (x.rate / dmax) * 100).toFixed(1)}%"></i></div>
        <div class="kb-v"><b>${pc(x.rate)}</b><small>세전 ${nz0((base * x.rate) / 100)}/년</small></div></div>`).join('');

    return `<p class="kb-lead">₩100만을 NZD로 바꾸는 비용은 <b>${esc(best.name)}</b>이 <b>${won(best.costWon)}</b>로 가장 싸고, ${esc(worst.name)}보다 <b>${won(worst.costWon - best.costWon)}</b> 아껴요.</p>
      <div class="hint">₩100만 환전 비용(매매기준율 대비) · 오늘 기준 ${R.r.toFixed(2)}원/NZ$ (${esc(R.date)})</div>
      <div class="kb-bars">${bars}</div>
      <p class="hint">은행마다 다른 인터넷 환전 수수료와 우대율은 <a href="https://exchange.kfb.or.kr/page/on_commission.php" target="_blank" rel="noopener">은행연합회 비교표</a>에서 직접 볼 수 있어요. 한국시간 평일 08~19시에 열리고, 해외 인터넷에서는 막힐 수 있어요. 위 막대는 이 표와 별개로 모은 값이에요.</p>
      <h3 class="kb-h">NZD 넣어두면 이자는? <span class="hint">연 금리, 세전</span></h3>
      <div class="legend"><span><i style="background:var(--kr)"></i>한국 은행 NZD 예금</span><span><i style="background:var(--nz)"></i>뉴질랜드 은행 예금(비교용)</span></div>
      <div class="kb-bars">${dep}</div>
      <p class="hint">한국 은행 NZD 정기예금 최고 <b>${pc(bKr.rate)}</b>(${esc(bKr.name.replace(/\s*\(.*\)/, ''))}, ${esc(bKr.term)}) vs 뉴질랜드 ${esc(bNz.name.replace('뉴질랜드 ', ''))} ${esc(bNz.term)} <b>${pc(bNz.rate)}</b> — ${(bNz.rate - bKr.rate).toFixed(2)}%p 차이. 수시입출 외화보통예금은 0.04% 수준이라 오래 둘 돈이면 정기예금이나 뉴질랜드 계좌가 나아요. ${esc(K.deposit.note)}</p>
      <details class="vt"><summary>표로 보기</summary><div class="tbl"><table><thead><tr><th>환전 방법</th><th>종류</th><th class="r">₩100만 비용</th><th class="r">받는 NZD</th><th>확인</th><th>메모</th></tr></thead><tbody>
      ${sorted.map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(x.kind)}</td><td class="r num">${x.costWon == null ? '—' : won(x.costWon)}</td><td class="r num">${x.got == null ? '—' : nzd(x.got)}</td><td>${chip(x.status)}</td><td style="white-space:normal;min-width:220px"><small>${esc(x.note)} ${srcA(x.src)}</small></td></tr>`).join('')}
      </tbody></table><table style="margin-top:10px"><thead><tr><th>예금</th><th>기간</th><th class="r">연 금리</th><th>조회일</th><th>확인</th><th>출처</th></tr></thead><tbody>
      ${Dp.map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(x.term)}</td><td class="r num">${pc(x.rate)}</td><td>${esc(x.asof)}</td><td>${chip(x.status)}</td><td>${srcA(x.src)}</td></tr>`).join('')}
      </tbody></table></div></details>`;
  }

  // ── 송금 ──
  function opts(R) {
    const M = K.remit, rb = M.recv.find((x) => x.bank === recvBank) || M.recv[0];
    return { r: R.r, usdkrw: R.usdkrw, spread: M.spread_pct, pref, recv: rb, mid: M.mid_fee_nzd };
  }
  // 은행이 공개한 NZD 우대율(pref)이 있으면 그 값, 없으면 화면의 가정값
  const own = (x, o) => (x.pref != null ? { ...o, pref: x.pref } : o);
  function remitView(R) {
    const M = K.remit, o = opts(R);
    const Q = M.items.filter((x) => x.nzd !== false).map((x) => ({ x, q: quote(x, amt, own(x, o)) })).sort((a, b) => a.q.cost - b.q.cost);
    const no = M.items.filter((x) => x.nzd === false);
    const best = Q[0], worst = Q[Q.length - 1], cmax = worst.q.cost || 1;
    const CL = { margin: ['환율 마진', 'var(--accent)'], kr: ['한국 송금·전신료', 'var(--c-krw)'], nz: ['중개·NZ 수취 수수료', 'var(--muted)'] };
    const rows = Q.map(({ x, q }, i) => {
      const seg = Object.keys(CL).map((k) => (q.parts[k] > 0 ? `<i style="width:${((q.parts[k] / cmax) * 100).toFixed(2)}%;background:${CL[k][1]}" title="${CL[k][0]} ${won(q.parts[k])}"></i>` : '')).join('');
      const gap = q.nzd - best.q.nzd;
      return `<div class="kb-row${i === 0 ? ' best' : ''}"><div class="kb-nm"><b>${esc(x.name)}</b><small>${x.pref != null ? `우대 ${x.pref}% 공개` : `우대 ${pref}% 가정`} · 수수료 ${won(q.fee + q.cable)} ${chip(x.status)}</small></div>
        <div class="kb-tr st">${seg}</div>
        <div class="kb-v"><b>${nzd(q.nzd)}</b><small>${i === 0 ? '최저 비용' : `−${nzd(-gap)}`} · 비용 ${pc(q.pct)}</small></div>
        ${x.note ? `<div class="kb-note">${esc(x.note)} ${srcA(x.src, x.src2)}</div>` : ''}</div>`;
    }).join('');
    const fixedSpread = Math.max(...Q.map((v) => v.q.parts.kr)) - Math.min(...Q.map((v) => v.q.parts.kr));
    const q0 = quote(best.x, amt, { ...o, pref: 0 }), q90 = quote(best.x, amt, { ...o, pref: 90 });
    const prefGain = q90.nzd - q0.nzd;

    return `<div class="calc">
        <label for="kb-amt">쓸 원화 (수수료 포함)<input id="kb-amt" type="text" inputmode="numeric" autocomplete="off" value="${Math.round(amt).toLocaleString('ko-KR')}" data-num><small class="hint" id="kb-amt-ko">${esc(fmtKo(amt))} · 약 US$${Math.round(amt / R.usdkrw).toLocaleString('en-US')}</small></label>
        <label for="kb-pref">우대율 가정 <b id="kb-pref-v">${pref}%</b><input id="kb-pref" type="range" min="0" max="90" step="10" value="${pref}"><small class="hint">NZD 우대율을 공개하지 않은 은행에 적용(마진 ${M.spread_pct}% 중 깎아주는 비율)</small></label>
        <label for="kb-recv">뉴질랜드 받는 은행<select id="kb-recv">${M.recv.map((x) => `<option${x.bank === recvBank ? ' selected' : ''}>${esc(x.bank)}</option>`).join('')}</select><small class="hint">수취 수수료 NZ$${o.recv.fee}${o.recv.note ? ' · ' + esc(o.recv.note) : ''} + 중개 NZ$${M.mid_fee_nzd}(가정)</small></label>
      </div>
      <p class="kb-lead">${won(amt)}을 보낼 때 가장 많이 받는 곳은 <b>${esc(best.x.name)}</b>(<b>${nzd(best.q.nzd)}</b>)예요. ${esc(worst.x.name)}보다 <b>${nzd(best.q.nzd - worst.q.nzd)}</b> 더 받아요.
        은행 간 고정 수수료 차이는 최대 ${won(fixedSpread)}인데, 우대율을 0%→90%로 올리면 <b>${nzd(prefGain)}</b>(${won(prefGain * R.r)}) 차이가 나요${prefGain * R.r > fixedSpread ? ' — 이 금액에선 <b>은행 고르기보다 우대율이 더 중요</b>해요' : ' — 이 금액에선 <b>고정 수수료가 더 중요</b>해요'}.</p>
      <div class="legend">${Object.values(CL).map(([n, c]) => `<span><i style="background:${c};height:8px"></i>${n}</span>`).join('')}<span>막대 = 총비용(원) · 오른쪽 = 받는 NZD</span></div>
      <div class="kb-bars">${rows}</div>
      ${no.length ? `<p class="kb-no">🚫 NZD로 못 보내는 곳: ${no.map((x) => `<b>${esc(x.name)}</b> — ${esc(x.note)} ${srcA(x.src, x.src2)}`).join(' · ')}</p>` : ''}
      <h3 class="kb-h">금액이 커지면? <span class="hint">총비용 %(가로축 로그)</span></h3>
      <div id="kb-curve"></div>
      <details class="vt"><summary>표로 보기</summary><div class="tbl"><table><thead><tr><th>은행</th><th class="r">송금수수료</th><th class="r">전신료</th><th class="r">우대율</th><th class="r">환율 마진</th><th class="r">NZ 쪽</th><th class="r">총비용</th><th class="r">받는 NZD</th><th>확인</th><th>출처</th></tr></thead><tbody>
      ${Q.map(({ x, q }) => `<tr><td>${esc(x.name)}</td><td class="r num">${won(q.fee)}</td><td class="r num">${won(q.cable)}</td><td class="r num">${x.pref ?? pref}%${x.pref != null ? '' : ' 가정'}</td><td class="r num">${won(q.parts.margin)}</td><td class="r num">${won(q.parts.nz)}</td><td class="r num">${won(q.cost)} <small>${pc(q.pct)}</small></td><td class="r num">${nzd(q.nzd)}</td><td>${chip(x.status)}</td><td>${srcA(x.src, x.src2)}</td></tr>`).join('')}
      </tbody></table></div></details>
      <p class="hint">${esc(M.spread_note)} ${srcA(M.spread_src)} ${esc(M.pref_note || '')} ${srcA(M.pref_src)} ${esc(M.mid_note)} ${esc(M.excluded)} ${srcA(M.excluded_src)} 깎기 전 마진은 모든 은행에 똑같이 넣었으니 <b>실제 차이는 은행 앱의 '송금 보낼 때 환율'과 우대율</b>로 확인하세요.</p>${refs(M)}`;
  }
  function refs(M) {
    return (M.refs || []).length ? `<h3 class="kb-h">직접 견줘 볼 자료</h3><ul class="kb-refs">${M.refs.map((x) => `<li><a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t)}</a><span>${esc(x.d)}</span><small>${esc(x.how)}</small></li>`).join('')}</ul>` : '';
  }

  /** 금액별 총비용% — 우대율별 띠(은행 간 최저~최고) */
  function curve(R) {
    const box = $('#kb-curve'); if (!box) return;
    const M = K.remit, o = opts(R);
    const xs = []; for (let e = 6; e <= 8.0001; e += 0.05) xs.push(Math.pow(10, e));
    const prefs = [...new Set([0, pref, 90])].sort((a, b) => a - b);
    const S = prefs.map((p) => xs.map((a) => {
      const ps = M.items.filter((x) => x.nzd !== false).map((x) => quote(x, a, { ...o, pref: p }).pct);
      return [Math.min(...ps), Math.max(...ps)];
    }));
    const W = 640, H = 230, L = 40, Rm = 74, T = 12, B = 26;
    const ymax = Math.ceil(Math.max(...S.flat().map((v) => v[1])) * 2) / 2 || 1;
    const x = (a) => L + ((Math.log10(a) - 6) / 2) * (W - L - Rm), y = (v) => T + (1 - v / ymax) * (H - T - B);
    const op = (p) => (p === pref ? 1 : 0.45);
    let g = '';
    for (let v = 0; v <= ymax + 1e-9; v += ymax > 3 ? 1 : 0.5) g += `<line x1="${L}" x2="${W - Rm}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--line)"/><text x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="var(--muted)">${v}%</text>`;
    [[1e6, '100만'], [3e6, '300만'], [1e7, '1천만'], [3e7, '3천만'], [1e8, '1억']].forEach(([a, t]) => { g += `<text x="${x(a).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="var(--muted)">${t}</text>`; });
    let marks = '', ends = [];
    S.forEach((s, k) => {
      const p = prefs[k];
      const up = s.map((v, i) => `${x(xs[i]).toFixed(1)},${y(v[1]).toFixed(1)}`), dn = s.map((v, i) => `${x(xs[i]).toFixed(1)},${y(v[0]).toFixed(1)}`).reverse();
      marks += `<path d="M${up.join('L')}L${dn.join('L')}Z" fill="var(--accent)" opacity="${(op(p) * 0.22).toFixed(2)}"/><path d="M${s.map((v, i) => `${x(xs[i]).toFixed(1)},${y(v[0]).toFixed(1)}`).join('L')}" fill="none" stroke="var(--accent)" stroke-width="2" opacity="${op(p)}"${p === pref ? '' : ' stroke-dasharray="4 3"'}/>`;
      ends.push({ yy: y(s[s.length - 1][0]), t: `우대 ${p}%`, b: p === pref });
    });
    ends.sort((a, b) => a.yy - b.yy); for (let i = 1; i < ends.length; i++) if (ends[i].yy - ends[i - 1].yy < 13) ends[i].yy = ends[i - 1].yy + 13;
    const lab = ends.map((e) => `<text x="${W - Rm + 6}" y="${(e.yy + 4).toFixed(1)}" font-size="11.5" fill="var(--ink)"${e.b ? ' font-weight="700"' : ''}>${e.t}</text>`).join('');
    const ax = Math.min(Math.max(amt, 1e6), 1e8);
    const now = `<line x1="${x(ax).toFixed(1)}" x2="${x(ax).toFixed(1)}" y1="${T}" y2="${H - B}" stroke="var(--ink)" stroke-dasharray="2 3" opacity=".6"/><text x="${x(ax).toFixed(1)}" y="${T - 2}" text-anchor="middle" font-size="10.5" fill="var(--muted)">입력 금액</text>`;
    box.innerHTML = `<div class="kb-cv"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="금액별 총비용 비율, 우대율별 은행 간 범위">${g}${marks}${now}${lab}<g class="kb-hl" style="display:none"><line y1="${T}" y2="${H - B}" stroke="currentColor" opacity=".35"/></g><rect x="${L}" y="${T}" width="${W - L - Rm}" height="${H - T - B}" fill="transparent"/></svg><div class="kb-tip" hidden></div></div>
      <p class="hint">띠 = 같은 우대율에서 은행 간 최저~최고 비용, 선 = 가장 싼 은행. 금액이 작을 땐 고정 수수료 때문에 띠가 넓고, 커질수록 띠가 좁아져 우대율(띠의 높이)이 비용을 좌우해요.</p>`;
    const svg = $('svg', box), hl = $('.kb-hl', box), tip = $('.kb-tip', box), ln = $('line', hl);
    const move = (ev) => {
      const pt = svg.getBoundingClientRect(), sx = ((ev.clientX - pt.left) / pt.width) * W;
      if (sx < L || sx > W - Rm) { hl.style.display = 'none'; tip.hidden = true; return; }
      const i = Math.max(0, Math.min(xs.length - 1, Math.round(((sx - L) / (W - L - Rm)) * (xs.length - 1))));
      const xx = x(xs[i]); ln.setAttribute('x1', xx); ln.setAttribute('x2', xx); hl.style.display = '';
      tip.hidden = false;
      tip.innerHTML = `<b>${esc(fmtKo(xs[i]) || won(xs[i]))}</b>${prefs.map((p, k) => `<div${p === pref ? ' style="font-weight:600"' : ''}>우대 ${p}%: ${pc(S[k][i][0])} ~ ${pc(S[k][i][1])}</div>`).join('')}`;
      const left = (xx / W) * pt.width; tip.style.left = `${Math.min(Math.max(left + 10, 0), pt.width - 170)}px`;
    };
    svg.addEventListener('pointermove', move); svg.addEventListener('pointerleave', () => { hl.style.display = 'none'; tip.hidden = true; });
  }

  function render() {
    const box = $('#kb-panel'); if (!box || !K) return;
    const R = rates();
    if (!R) { box.querySelector('.kb-body').innerHTML = '<p class="hint">환율을 불러오는 중…</p>'; return; }
    box.querySelectorAll('.seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kb === view)));
    const body = box.querySelector('.kb-body');
    body.innerHTML = view === 'ex' ? exchangeView(R) : remitView(R);
    if (view === 'rm') {
      curve(R);
      const a = $('#kb-amt'), p = $('#kb-pref');
      a.addEventListener('change', () => { const v = parse(a.value); if (v > 0) { amt = v; if (!window.FXSend?.set({ krw: v })) render(); $('#kb-amt')?.focus(); } });
      a.addEventListener('input', () => { const v = parse(a.value); $('#kb-amt-ko').textContent = v > 0 ? `${fmtKo(v)} · 약 US$${Math.round(v / R.usdkrw).toLocaleString('en-US')}` : ''; });
      p.addEventListener('input', () => { $('#kb-pref-v').textContent = `${p.value}%`; });
      p.addEventListener('change', () => { pref = +p.value; render(); $('#kb-pref')?.focus(); });
      $('#kb-recv').addEventListener('change', (e) => { recvBank = e.target.value; render(); $('#kb-recv')?.focus(); });
    }
    const age = Math.round((Date.parse(today()) - Date.parse(K.checked)) / 864e5);
    $('.kb-fresh', box).innerHTML = `${age > 10 ? '⚠️ ' : ''}마지막 확인 ${esc(K.checked)}${age > 0 ? ` (${age}일 전)` : ' (오늘)'} · 매주 자동 재확인${age > 10 ? ' — 이번 주 갱신이 늦어지고 있어요' : ''}`;
    const ch = (K.changes || [])[0];
    $('.kb-chg', box).hidden = !ch;
    if (ch) $('.kb-chg', box).innerHTML = `<summary>${esc(ch.date)} 확인에서 바뀐 것 (${ch.items.length})</summary><ul>${ch.items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
    $('.kb-src:not(.kb-chg)', box).innerHTML = `<summary>출처 (${K.sources.length}) · ${esc(K.checked)} 확인</summary><ol>${K.sources.map((s) => `<li><a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.t)}</a></li>`).join('')}</ol>`;
  }

  function mount(D) {
    FX = D || FX;
    const box = $('#kb-panel'); if (!box) return;
    if (!mounted) {
      mounted = true;
      box.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => { view = b.dataset.kb; render(); }));
      if (window.FXSend) { amt = window.FXSend.get().krw; window.addEventListener('fx:send', () => { const v = window.FXSend.get().krw; if (v !== amt || document.activeElement?.id === 'kb-amt') { amt = v; render(); } }); }
      fetch('data/kr-banks.json', { cache: 'no-cache' }).then((r) => r.json()).then((j) => { K = j; if (pref == null) pref = j.remit.pref_default; render(); })
        .catch(() => { box.querySelector('.kb-body').innerHTML = '<p class="hint">은행 비교 자료를 불러오지 못했어요.</p>'; });
      return;
    }
    render();
  }
  if (root.__FX) mount(root.__FX);
  root.addEventListener('fx:data', (e) => mount(e.detail));
  if (!root.__FX && document.readyState !== 'loading') mount(null);
  else if (!root.__FX) document.addEventListener('DOMContentLoaded', () => mount(null));
})(typeof window !== 'undefined' ? window : globalThis);
