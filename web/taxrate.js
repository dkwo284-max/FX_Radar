// 🧾 이자에 붙는 세금: 내 정보(버는 돈·거주 상태·IRD 번호·과도기 거주자)로 은행 이자(RWT)·PIE(PIR)·IBKR(해외 이자) 세율을 계산.
// 은행 탭의 세율 칸(NZD 세후 이자·USD 외화예금·IBKR 이자·송금 경로)이 모두 이 값을 씀. 입력은 이 기기(localStorage)에만 저장.
// 근거(2026-12 확인, IRD): RWT 표 2024-07-31부터 $15,600 / $53,500 / $78,100 / $180,000 → 10.5·17.5·30·33·39%,
//   IRD 번호를 안 내면 45%(비신고 세율), 번호는 냈는데 세율을 안 고르면 33%. 더 뗀 세금은 연말 정산 때 돌려받음.
//   PIR(2025-04-01부터): 지난 2년 중 한 해라도 과세소득 ≤ $15,600 이고 과세소득+PIE 소득 ≤ $53,500 → 10.5%,
//   과세소득 ≤ $53,500 이고 합계 ≤ $78,100 → 17.5%, 그 밖 28%. 비거주자 28%.
//   과도기 거주자: 10년 동안 NZ 세금 거주자가 아니었다가 거주자가 되면 48개월 동안 해외 이자·배당 등 면세(근로·용역 소득 제외).
//   비거주자 NRWT: 한국(조세조약) 이자 10%. 한국 거주자의 국외 이자는 한국에서 신고(대략 15.4%로 가정 — 확인 필요).
(function (root) {
  'use strict';
  const RWT = [[15600, 10.5], [53500, 17.5], [78100, 30], [180000, 33], [Infinity, 39]];
  const ND = 45, DEF = 33, PIR_MAX = 28, NRWT_KR = 10, KR = 15.4;
  /** 기간별 금액 → 1년 금액. per: y 연 · m 월 · w 주 · h 시급(주당 hrs 시간) */
  const annual = (v, per, hrs) => { const n = Number(v) || 0; return per === 'h' ? n * (Number(hrs) || 0) * 52 : per === 'm' ? n * 12 : per === 'w' ? n * 52 : n; };
  const rwt = (inc) => RWT.find(([hi]) => inc <= hi)[1];
  const bracket = (inc) => { let lo = 0; for (const [hi, rate] of RWT) { if (inc <= hi) return { lo, hi, rate }; lo = hi; } return null; };
  const pir = (taxable, pie) => (taxable <= 15600 && taxable + pie <= 53500 ? 10.5 : taxable <= 53500 && taxable + pie <= 78100 ? 17.5 : PIR_MAX);
  const entered = (v) => v !== '' && v != null && Number.isFinite(Number(v));
  /**
   * p = { res: 'nz'|'kr', inc(버는 돈, 이자 빼고), per, hrs, dep(맡길 돈 NZ$), ird(IRD 번호 냄), tr(과도기 거주자) }, rate = 이자 가늠 금리(%)
   * → { kind, bank(NZ 은행 이자), pie(PIE 상품), ibkr(해외 이자), base(한계 구간 세율), earned, interest, total, has, br }
   */
  function calc(p, rate = 4) {
    const has = entered(p.inc), earned = has ? Math.max(0, annual(p.inc, p.per, p.hrs)) : 0;
    const interest = (Math.max(0, Number(p.dep) || 0) * (rate || 0)) / 100, total = earned + interest;
    if (p.res === 'kr') return { kind: 'kr', bank: KR, pie: PIR_MAX, ibkr: KR, nz: NRWT_KR, base: KR, earned, interest, total, has: true, br: null };
    const base = has ? rwt(total) : DEF, noIrd = p.ird === false;
    return {
      kind: noIrd ? 'noird' : 'nz', base, earned, interest, total, has, tr: !!p.tr, br: has ? bracket(total) : null,
      bank: noIrd ? ND : base,
      pie: has && !noIrd ? pir(earned, interest) : PIR_MAX,   // 지난 2년 소득 대신 올해 소득으로 가늠. 맡길 돈 이자를 PIE 소득으로 봄
      ibkr: p.tr ? 0 : base,   // 해외 이자는 미리 떼지 않고 연말 IR3 신고 때 한계세율. 과도기 거주자는 48개월 면세
    };
  }
  /** 직접 고른 세율 하나 → 상품별. PIE 는 최대 28%(한국 거주자 대략값이면 비거주자 28%), 45%(IRD 번호 안 냄)는 NZ 은행이 떼는 세율이라 IBKR(미리 안 뗌)은 33%로 가정 */
  const manual = (m) => ({ bank: m, pie: m === KR ? PIR_MAX : Math.min(m, PIR_MAX), ibkr: m === ND ? DEF : m });
  const api = { RWT, ND, DEF, PIR_MAX, NRWT_KR, KR, annual, rwt, bracket, pir, calc, manual };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  if (!root.document) return;

  // ── 상태 ──
  const doc = root.document, $ = (s, el = doc) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const parse = (s) => (root.NumFmt && root.NumFmt.parse ? root.NumFmt.parse(s) : Number(String(s).replace(/[^\d.]/g, '')));
  const fmt = (v) => (root.NumFmt && root.NumFmt.fmt ? root.NumFmt.fmt(v) : String(v));
  const nz0 = (v) => `NZ$${Math.round(v).toLocaleString('en-NZ')}`;
  const pc = (v) => `${Number(v) % 1 ? Number(v).toFixed(1) : Number(v)}%`;
  const krw = (v) => { const r = root.__FX && root.__FX.pairs && root.__FX.pairs.KRW && root.__FX.pairs.KRW.last; if (!r || !(v > 0)) return ''; const k = root.NumFmt && root.NumFmt.ko ? root.NumFmt.ko(v * r) : ''; return k ? `약 ₩${k.replace(/ ?원$/, '')}` : ''; };
  const KEY = 'fx.tax.v1';
  const MAN = [[10.5, '10.5% (연 $15,600 이하)'], [17.5, '17.5% ($53,500 이하)'], [30, '30% ($78,100 이하)'], [33, '33% ($180,000 이하)'], [39, '39% ($180,000 초과)'], [45, '45% (IRD 번호 안 냄)'], [15.4, '15.4% (한국 거주자 대략)']];
  const PER = [['y', '1년'], ['m', '한 달'], ['w', '한 주'], ['h', '시급']];
  let S = { mode: 'auto', manual: 33, p: { res: 'nz', inc: '', per: 'y', hrs: 40, dep: 50000, ird: true, tr: false } };
  let hintR = null, hintWho = '';
  try {
    const s = JSON.parse(root.localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') S = { ...S, ...s, p: { ...S.p, ...(s.p || {}) } };
    else {   // 예전에 송금 경로·IBKR 칸에서 세율을 직접 골랐으면 그 값을 '직접 고름'으로 이어 받음
      const r = JSON.parse(root.localStorage.getItem('fx.routes.v1') || 'null');
      if (r && r.tax != null && +r.tax !== DEF) S = { ...S, mode: 'manual', manual: +r.tax };
    }
  } catch (e) { /* 저장 불가 — 기본값 */ }
  const save = () => { try { root.localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* 무시 */ } };
  const rateNow = () => (hintR > 0 ? hintR : 4);
  const now = () => calc(S.p, rateNow());
  /** 지금 쓰는 세율: { mode, bank, pie, ibkr, why(짧은 설명) } */
  function get() {
    if (S.mode === 'manual') { const m = +S.manual; return { mode: 'manual', ...manual(m), why: m === ND ? '직접 고른 세율 · IBKR 이자는 미리 떼지 않아 33%로 가정' : '직접 고른 세율' }; }
    const c = now();
    const why = c.kind === 'kr' ? '한국 거주자 대략값' : !c.has ? '버는 돈을 넣기 전이라 은행 기본값' : `연 소득 약 ${nz0(c.total)} 기준${c.kind === 'noird' ? ' · IRD 번호 안 냄' : ''}${c.tr ? ' · 과도기 거주자' : ''}`;
    return { mode: 'auto', ...c, why };
  }

  // ── 세율 칸(각 섹션): 첫 줄 '내 정보로 계산' + 직접 고르기 ──
  function opts() {
    const c = now(), auto = S.mode === 'auto';
    const aL = c.kind === 'kr' ? `내 정보: ${pc(c.bank)} (한국 거주자 대략)` : c.has ? `내 정보: ${pc(c.bank)}${c.ibkr !== c.bank ? ` · IBKR ${pc(c.ibkr)}` : ''}${c.pie !== c.bank ? ` · PIE ${pc(c.pie)}` : ''}` : '내 정보: 33% (버는 돈 넣기 전)';
    return `<option value="auto"${auto ? ' selected' : ''}>${esc(aL)}</option>${MAN.map(([v, l]) => `<option value="${v}"${!auto && +S.manual === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}`;
  }
  /** 섹션에 넣을 세율 칸 HTML (id 는 select 의 id) */
  const field = (id, label = '이자 세율') => `<div class="tx-fld"><label for="${id}">${esc(label)}</label><select id="${id}" data-tx>${opts()}</select><button type="button" class="tx-open" data-tx-open>🧾 내 정보로 계산·근거</button></div>`;

  // ── 패널 ──
  const box = () => doc.getElementById('tx-panel');
  const segB = (attr, v, on, label) => `<button type="button" data-${attr}="${v}" aria-pressed="${on}">${label}</button>`;
  function form() {
    const b = box(); if (!b || $('#tx-d', b)) return;
    const p = S.p;
    b.innerHTML = `<details class="tx" id="tx-d"><summary><span class="tx-ic" aria-hidden="true">🧾</span><span class="tx-sum" id="tx-sum"></span><span class="tx-go">내 정보</span></summary>
      <div class="tx-body">
        <p class="hint">버는 돈과 몇 가지를 넣으면 은행 이자·PIE 상품·IBKR(해외) 이자에 붙는 세율을 골라 은행 탭 계산에 모두 써요. 입력은 이 기기에만 저장돼요.</p>
        <div class="tx-row"><span class="tx-l">세금상 어디 거주자인가요?</span><div class="seg" role="group" aria-label="세금상 거주">${segB('txr', 'nz', p.res !== 'kr', 'NZ 세금 거주자')}${segB('txr', 'kr', p.res === 'kr', '아직 한국 거주자')}</div>
          <small class="hint">NZ에 12개월 중 183일 넘게 있거나 NZ에 늘 사는 집이 있으면 보통 NZ 세금 거주자예요.</small></div>
        <div class="calc tx-nz">
          <label for="tx-inc">버는 돈 (세전, 이자 빼고)<span class="tx-inc"><input id="tx-inc" type="text" inputmode="decimal" autocomplete="off" placeholder="예: 70,000" value="${p.inc === '' ? '' : esc(fmt(p.inc))}" data-num><select id="tx-per" aria-label="버는 돈 기간">${PER.map(([k, l]) => `<option value="${k}"${p.per === k ? ' selected' : ''}>${l}</option>`).join('')}</select></span><small class="hint" id="tx-inc-ko"></small></label>
          <label for="tx-hrs" id="tx-hrs-w"${p.per === 'h' ? '' : ' hidden'}>일주일에 일하는 시간<input id="tx-hrs" type="text" inputmode="decimal" autocomplete="off" value="${esc(p.hrs)}" data-num></label>
          <label for="tx-dep">맡길 돈 (NZ$, 이자 가늠용)<input id="tx-dep" type="text" inputmode="numeric" autocomplete="off" value="${esc(fmt(p.dep))}" data-num><small class="hint" id="tx-dep-ko"></small></label>
        </div>
        <div class="tx-row tx-nz"><span class="tx-l">은행에 IRD 번호를 냈나요?</span><div class="seg" role="group" aria-label="IRD 번호">${segB('txi', '1', p.ird !== false, '냈어요')}${segB('txi', '0', p.ird === false, '아직이요')}</div></div>
        <div class="tx-row tx-nz"><span class="tx-l">과도기 거주자인가요? <small>(새로 온 사람 4년 혜택)</small></span><div class="seg" role="group" aria-label="과도기 거주자">${segB('txt', '1', !!p.tr, '예')}${segB('txt', '0', !p.tr, '아니요')}</div>
          <small class="hint">지난 10년 동안 NZ 세금 거주자가 아니었다가 거주자가 된 지 48개월이 안 됐으면 보통 해당돼요(신청 없이 자동, 평생 한 번). 본인이나 배우자가 Working for Families를 신청하면 끝나요.</small></div>
        <div id="tx-out" aria-live="polite"></div>
        <div class="tx-row"><span class="tx-l">계산 대신 직접 고르기</span><div class="seg tx-man" role="group" aria-label="세율 직접 고르기" id="tx-man"></div></div>
        <p class="hint tx-src">근거: <a href="https://www.ird.govt.nz/income-tax/withholding-taxes/resident-withholding-tax-rwt/using-the-right-rwt-tax-rate" target="_blank" rel="noopener">IRD RWT 세율</a> · <a href="https://www.ird.govt.nz/income-tax/income-tax-for-individuals/types-of-individual-income/portfolio-investment-entity-income-for-individuals/prescribed-investor-rates/find-my-prescribed-investor-rate" target="_blank" rel="noopener">IRD PIR</a> · <a href="https://www.ird.govt.nz/roles/new-zealand-tax-residents/temporary-tax-exemption" target="_blank" rel="noopener">IRD 과도기 거주자</a> · <a href="https://www.ird.govt.nz/income-tax/withholding-taxes/non-resident-withholding-tax-nrwt/deduct-nrwt-at-the-right-rate/nrwt-rates-for-dta-countries" target="_blank" rel="noopener">IRD 조세조약 NRWT</a> (2026-12 확인). 세무 조언이 아니라 가늠용이에요.</p>
      </div></details>`;
  }
  // 소득 구간 사다리: 구간마다 같은 폭, 내 소득 위치는 구간 안에서 비례
  function ladder(c) {
    const i = RWT.findIndex(([hi]) => c.total <= hi), lo = i ? RWT[i - 1][0] : 0, hi = RWT[i][0] === Infinity ? Math.max(lo * 2, c.total * 1.05) : RWT[i][0];
    const x = Math.min(99.5, (i + Math.min(1, (c.total - lo) / (hi - lo))) * 20);
    const cells = RWT.map(([h, r], k) => `<span class="tx-b${k === i ? ' on' : ''}" style="--k:${k}">${pc(r)}</span>`).join('');
    const ticks = RWT.slice(0, -1).map(([h], k) => `<i style="left:${(k + 1) * 20}%">$${(h / 1000).toLocaleString('en-NZ')}k</i>`).join('');
    const up = RWT[i][0] !== Infinity ? `다음 구간(${pc(RWT[i + 1][1])})까지 ${nz0(RWT[i][0] - c.total)} 남음` : '가장 높은 구간';
    return `<div class="tx-lad" role="img" aria-label="소득 구간에서 내 위치: ${esc(nz0(c.total))}, 세율 ${pc(c.base)}"><div class="tx-bar">${cells}<u style="left:${x.toFixed(1)}%"></u></div><div class="tx-tk">${ticks}</div></div>
      <p class="hint">연 소득 ${nz0(c.total)} = 버는 돈 ${nz0(c.earned)} + 이자 약 ${nz0(c.interest)} → <b>${pc(c.base)} 구간</b> (${up}). 이자도 소득에 들어가요.</p>`;
  }
  function out() {
    const b = box(); if (!b) return;
    form();
    const g = get(), c = now(), p = S.p, kr = p.res === 'kr';
    b.querySelectorAll('.tx-nz').forEach((e) => { e.hidden = kr; });
    const hw = $('#tx-hrs-w', b); if (hw) hw.hidden = kr || p.per !== 'h';
    const sum = $('#tx-sum', b);
    if (sum) {
      const pr = (k, v, first) => `<span class="tx-p">${first ? '' : '· '}${k} <b>${pc(v)}</b></span>`;   // 이름과 세율이 줄바꿈으로 갈라지지 않게
      sum.innerHTML = S.mode === 'manual' ? `${pr('이자 세율', g.bank, 1)}${g.ibkr !== g.bank ? pr('IBKR', g.ibkr) : ''}<small>직접 고른 값 · 펼쳐서 내 정보로 계산할 수 있어요</small>`
        : c.kind !== 'kr' && !c.has ? `${pr('이자 세율', 33, 1)}<small>버는 돈을 넣으면 알아서 골라요 (지금은 세율을 안 고른 사람의 은행 기본값)</small>`
          : `${pr('은행 이자', g.bank, 1)}${pr('PIE', g.pie)}${pr('IBKR', g.ibkr)}<small>${esc(g.why)}${c.kind === 'kr' ? ' · 확인 필요' : ''}</small>`;
    }
    const io = $('#tx-inc-ko', b), dk = $('#tx-dep-ko', b);
    if (io) io.textContent = c.has && p.per !== 'y' ? `1년 ${nz0(c.earned)}${krw(c.earned) ? ` · ${krw(c.earned)}` : ''}` : c.has ? krw(c.earned) : '';
    if (dk) dk.textContent = `1년 이자 약 ${nz0(c.interest)} (${hintWho ? `${hintWho} ` : ''}1년 정기예금 ${rateNow().toFixed(2)}% 가정)`;
    const man = $('#tx-man', b);
    if (man) man.innerHTML = segB('txm', 'auto', S.mode === 'auto', '내 정보로') + MAN.map(([v]) => segB('txm', v, S.mode === 'manual' && +S.manual === v, pc(v))).join('');
    const o = $('#tx-out', b); if (!o) return;
    const tile = (label, v, sub) => `<div class="nb-k"><span>${label}</span><b>${v}</b><small>${sub}</small></div>`;
    let tiles, notes = [];
    if (kr) {
      tiles = tile('NZ 은행 이자', pc(KR), `NZ에서 ${NRWT_KR}%(한국 조세조약 NRWT) 떼고, 한국에서 나머지 — 대략`) + tile('PIE 상품', `${PIR_MAX}%`, 'NZ 비거주자 PIR') + tile('IBKR 이자', pc(KR), '한국 종합소득세 신고 대상 — 대략');
      notes = ['한국 거주자라면 국외 이자는 국내에서 원천징수되지 않아 금액과 상관없이 5월 종합소득세 신고 대상일 수 있어요. NZ에서 뗀 세금은 외국납부세액공제로 빼요.',
        '15.4%(소득세 14% + 지방소득세)는 이자·배당이 연 ₩2천만 이하일 때의 대략값이에요. 넘으면 다른 소득과 합쳐 더 높은 세율이 붙을 수 있어요. 한국 쪽 계산은 확인이 필요해요.'];
    } else if (!c.has) {
      tiles = tile('NZ 은행 이자', '33%', '세율을 안 고르면 은행이 떼는 기본값') + tile('PIE 상품', `${PIR_MAX}%`, 'PIR을 안 알리면 기본값') + tile('IBKR 이자', '33%', '해외 이자 — 버는 돈을 넣으면 계산');
      notes = ['버는 돈을 넣으면 소득 구간에 맞는 세율로 바꿔요.'];
    } else {
      tiles = tile('NZ 은행 이자 (RWT)', pc(c.bank), c.kind === 'noird' ? `IRD 번호를 안 내면 45%. 내면 ${pc(c.base)}` : `은행에 이 세율을 알려 주세요(안 알리면 33%)`)
        + tile('PIE 상품 (PIR)', pc(c.pie), c.kind === 'noird' ? 'IRD 번호를 안 내면 28%' : '지난 2년 소득으로 정해요(올해 소득으로 가늠)')
        + tile('IBKR 이자 (해외)', pc(c.ibkr), c.tr ? '과도기 거주자: 해외 이자 48개월 면세' : '미리 떼지 않아 연말 IR3 신고 때 같은 세율');
      notes = [c.kind === 'noird' ? '은행에 IRD 번호를 안 내면 45%를 떼요. 더 뗀 세금은 연말 정산(소득세 계산) 때 돌려받을 수 있지만, 은행이 바로 돌려주지는 않아요.' : '세율은 내가 은행에 알려야 해요. 소득 구간보다 낮게 고르면 연말에 모자란 세금을 내야 해요.',
        c.tr ? 'IBKR 이자는 해외 이자라 과도기 거주자 4년 동안 NZ 세금이 없어요. 해외 근로·용역 소득은 면세가 아니에요. IBKR(미국) 쪽에서 세금을 떼는지는 계좌 서류(W-8BEN)에 따라 달라 확인이 필요해요.'
          : 'IBKR 이자는 해외 이자라 NZ 은행처럼 미리 떼지 않아요. 연말 소득세 신고(IR3)에 넣어 내 소득 구간 세율로 내요. IBKR(미국) 쪽에서 세금을 떼는지는 계좌 서류(W-8BEN)에 따라 달라 확인이 필요해요.',
        'PIE 세율(PIR)은 올해가 아니라 지난 2년 중 한 해의 소득으로 정해요. 처음 거주자가 된 첫 2년은 계산 방법을 신고서에 설명해야 해서 확인이 필요해요.'];
    }
    o.innerHTML = `<div class="tx-k">${tiles}</div>${!kr && c.has ? ladder(c) : ''}<ul class="pnotes">${notes.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      ${S.mode === 'manual' ? `<p class="hint"><b>지금은 직접 고른 ${pc(S.manual)}를 쓰고 있어요.</b> 위 계산을 쓰려면 아래에서 '내 정보로'를 누르세요.</p>` : ''}`;
  }
  // 바뀌면: 모든 세율 칸 다시 채우고 패널 갱신, 다른 화면(nzbanks·routes)에 알림
  let tm = 0;
  function emit(later) {
    doc.querySelectorAll('select[data-tx]').forEach((s) => { s.innerHTML = opts(); });
    out();
    clearTimeout(tm);
    const fire = () => root.dispatchEvent(new CustomEvent('fx:tax', { detail: get() }));
    if (later) tm = setTimeout(fire, 250); else fire();
  }
  const setP = (k, v, later) => { S.p = { ...S.p, [k]: v }; save(); emit(later); };
  const choose = (v) => { if (v === 'auto') S.mode = 'auto'; else { S.mode = 'manual'; S.manual = +v; } save(); emit(); };

  doc.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches && t.matches('select[data-tx]')) { choose(t.value); return; }
    if (t.id === 'tx-per') setP('per', t.value);
  });
  doc.addEventListener('input', (e) => {
    const t = e.target; if (!t || !t.id) return;
    if (t.id === 'tx-inc') setP('inc', String(t.value).trim() === '' ? '' : parse(t.value), true);
    else if (t.id === 'tx-hrs') setP('hrs', parse(t.value), true);
    else if (t.id === 'tx-dep') setP('dep', parse(t.value), true);
  });
  doc.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-txr],[data-txi],[data-txt],[data-txm],[data-tx-open]'); if (!t) return;
    if (t.dataset.txr) { setP('res', t.dataset.txr); t.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === t))); }
    else if (t.dataset.txi) { setP('ird', t.dataset.txi === '1'); t.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === t))); }
    else if (t.dataset.txt) { setP('tr', t.dataset.txt === '1'); t.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === t))); }
    else if (t.dataset.txm) choose(t.dataset.txm);
    else if (t.hasAttribute('data-tx-open')) { const d = $('#tx-d'); if (d) { d.open = true; box().scrollIntoView({ behavior: 'smooth', block: 'start' }); } }
  });
  root.addEventListener('fx:data', () => out());

  /** 은행 탭 자료가 오면 이자 가늠 금리(1년 정기예금 최고)를 받음 */
  function hint(h) {
    if (!h || !(h.rate > 0) || (h.rate === hintR && h.who === hintWho)) return;
    hintR = h.rate; hintWho = h.who || '';
    const before = JSON.stringify(get()); out();
    if (JSON.stringify(get()) !== before) emit();
  }
  root.FXTax = { ...api, get, field, opts, hint, choose, state: () => JSON.parse(JSON.stringify(S)) };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', out); else out();
})(typeof window !== 'undefined' ? window : globalThis);
