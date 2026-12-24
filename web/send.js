// 보내는 방향과 금액은 한 번만 — 맨 위 막대에 넣은 값을 오늘·전망·송금·은행 탭이 모두 같이 쓴다.
// 저장: 이 기기(fx.send) + 코드가 연결돼 있으면 서버(sync.js). 바뀌면 'fx:send' 이벤트를 보낸다.
(function (root) {
  'use strict';
  const KEY = 'fx.send', $ = (s) => document.querySelector(s);
  const load = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const raw = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const CH = {
    nz: [[1e6, '100만'], [1e7, '1천만'], [5e7, '5천만'], [1e8, '1억'], [1e9, '10억']],
    kr: [[1000, '1천'], [5000, '5천'], [10000, '1만'], [50000, '5만'], [100000, '10만']],
  };
  const LIM = { nz: [10000, 5e10], kr: [10, 5e7] };
  const ok = (dir, v) => v >= LIM[dir][0] && v <= LIM[dir][1];

  /** 처음 한 번: 예전 화면들에 넣어 둔 방향·금액에서 가져온다 */
  function first() {
    const plan = load('fx.remitPlan') || {}, prof = load('hub.profile') || {}, routes = load('fx.routes.v1') || {}, d0 = raw('fx.dir');
    const dir = d0 === 'kr' || d0 === 'nz' ? d0 : plan.dir === 'nz2kr' && +plan.amt > 0 ? 'kr' : 'nz';
    const krw = [routes.amt !== 1e8 ? +routes.amt : 0, plan.dir !== 'nz2kr' ? +plan.amt : 0, +prof.remit].find((v) => ok('nz', v)) || 1e7;
    const nzd = [plan.dir === 'nz2kr' ? +plan.amt : 0].find((v) => ok('kr', v)) || 1000;
    return { dir, krw, nzd };
  }
  function read() {
    const s = load(KEY), f = first();
    return s ? { dir: s.dir === 'kr' ? 'kr' : 'nz', krw: ok('nz', +s.krw) ? +s.krw : f.krw, nzd: ok('kr', +s.nzd) ? +s.nzd : f.nzd } : f;
  }
  let st = read();
  const amt = () => (st.dir === 'nz' ? st.krw : st.nzd);
  const rate = () => (root.FXApp && root.FXApp.now ? root.FXApp.now() : root.__FX && root.__FX.pairs.KRW.last) || 0;
  const wonS = (v) => (root.NumFmt && NumFmt.ko(v)) || `${Math.round(v).toLocaleString('ko-KR')}원`;
  const nzS = (v) => `NZ$${Math.round(v).toLocaleString('en-NZ')}`;
  /** 내 금액을 r(1 NZD 의 원화)로 바꿨을 때 받는 돈 */
  const out = (r) => (st.dir === 'nz' ? st.krw / r : st.nzd * r);
  const outS = (r) => (st.dir === 'nz' ? nzS(out(r)) : wonS(out(r)));
  const inS = () => (st.dir === 'nz' ? wonS(st.krw) : nzS(st.nzd));

  function set(p) {
    const n = { ...st };
    if (p.dir === 'nz' || p.dir === 'kr') n.dir = p.dir;
    if (p.krw != null && ok('nz', +p.krw)) n.krw = Math.round(+p.krw);
    if (p.nzd != null && ok('kr', +p.nzd)) n.nzd = Math.round(+p.nzd * 100) / 100;
    if (p.amt != null && ok(n.dir, +p.amt)) {
      if (n.dir === 'nz') n.krw = Math.round(+p.amt); else n.nzd = Math.round(+p.amt * 100) / 100;
    }
    if (n.dir === st.dir && n.krw === st.krw && n.nzd === st.nzd) return false;
    st = n;
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* 저장 불가 */ }
    if (root.FXSync) root.FXSync.saved(KEY);
    draw();
    root.dispatchEvent(new Event('fx:send'));
    return true;
  }

  function draw() {
    const b = $('#sendbar');
    if (!b) return;
    if (!b.firstElementChild) {
      b.innerHTML = `<div class="sb-dir" role="group" aria-label="보내는 방향">
          <button type="button" data-send-dir="nz"><span aria-hidden="true">🇰🇷→🇳🇿</span> 뉴질랜드로</button>
          <button type="button" data-send-dir="kr"><span aria-hidden="true">🇳🇿→🇰🇷</span> 한국으로</button></div>
        <label class="sb-amt" for="send-amt"><span class="sb-l">보낼 금액</span><span class="sb-in"><i id="send-pre">NZ$</i><input id="send-amt" type="text" inputmode="decimal" autocomplete="off" data-num><i id="send-suf">원</i></span></label>
        <div class="sb-out" id="send-out" aria-live="polite"></div>
        <div class="sb-ch" id="send-ch" role="group" aria-label="금액 빠르게 고르기"></div>`;
    }
    const nz = st.dir === 'nz', i = $('#send-amt'), r = rate();
    b.querySelectorAll('[data-send-dir]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.sendDir === st.dir)));
    $('#send-pre').hidden = nz;
    $('#send-suf').hidden = !nz;
    if (document.activeElement !== i) i.value = root.NumFmt ? NumFmt.fmt(amt()) : amt();
    $('#send-out').innerHTML = r ? `${nz ? `${wonS(st.krw)} → ` : ''}지금 환율로 약 <b>${outS(r)}</b>` : '';
    $('#send-ch').innerHTML = CH[st.dir].map(([v, l]) => `<button type="button" data-send-amt="${v}" aria-pressed="${v === amt()}">${nz ? l : `$${l}`}</button>`).join('');
  }

  document.addEventListener('click', (e) => {
    const near = (q) => (e.target.closest ? e.target.closest(q) : null);
    const d = near('[data-send-dir]'), a = near('[data-send-amt]');
    if (d) set({ dir: d.dataset.sendDir });
    else if (a) set({ amt: +a.dataset.sendAmt });
  });
  let timer = null;
  function take() {
    clearTimeout(timer);
    const i = $('#send-amt'), v = root.NumFmt ? NumFmt.parse(i.value) : +i.value;
    if (v > 0) set({ amt: v });
  }
  document.addEventListener('input', (e) => { if (e.target.id === 'send-amt') { clearTimeout(timer); timer = setTimeout(take, 350); } });
  document.addEventListener('focusout', (e) => { if (e.target.id === 'send-amt') { take(); setTimeout(draw, 0); } });
  document.addEventListener('keydown', (e) => { if (e.target.id === 'send-amt' && e.key === 'Enter') e.target.blur(); });
  // 다른 사람 코드로 바꾸거나 서버에서 받아오면 그 값으로
  root.addEventListener('fx:sync', () => {
    const n = read();
    if (JSON.stringify(n) === JSON.stringify(st)) return;
    st = n; draw(); root.dispatchEvent(new Event('fx:send'));
  });
  ['fx:data', 'fx:live'].forEach((ev) => root.addEventListener(ev, draw));

  root.FXSend = { get: () => ({ ...st, amt: amt() }), set, out, outS, inS, wonS, nzS };
  draw();
})(window);
