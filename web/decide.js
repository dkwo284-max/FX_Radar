// 결론 하나 — 지금 위치(1년) · 규칙 신호 · 과거 확률을 한 가지 답으로 묶는다. AI 없음.
// '오늘'의 결론, '전망'의 머리글, '매달 나눠 보내기'가 모두 이 파일의 같은 함수를 쓴다(화면마다 말이 달라지지 않게).
// 계산 함수는 tests/decide_test.js 에서 node 로도 검사한다.
(function (root) {
  'use strict';
  const POS = ['아주 불리', '불리', '보통', '유리', '아주 유리'];
  // 전망 기간 → 확률 표의 가장 가까운 기간
  const HZ = { short: '1개월', mid: '3개월', long: '6개월' };
  const RULE = 0.12, UP = 60, DOWN = 40;   // 규칙 신호가 중립을 벗어나는 점수 · 과거 확률을 한쪽으로 보는 선(%)

  /** 1년 위치(0=최저, 100=최고) → 내 방향에서 -2(아주 불리) ~ 2(아주 유리). dir: 'nz' 원화→NZD · 'kr' NZD→원화 */
  function level(pct, dir) {
    const k = pct >= 90 ? 2 : pct >= 70 ? 1 : pct >= 30 ? 0 : pct >= 10 ? -1 : -2;
    return dir === 'kr' ? k : k === 0 ? 0 : -k;
  }
  const levelName = (l) => POS[l + 2];

  /** 규칙 신호(score)와 과거 확률(pUp %)을 합친 방향. 서로 반대면 'mixed' 로 두고 방향을 정하지 않는다. */
  function direction(score, pUp) {
    const rule = score == null ? 0 : score >= RULE ? 1 : score <= -RULE ? -1 : 0;
    const past = pUp == null ? 0 : pUp >= UP ? 1 : pUp <= DOWN ? -1 : 0;
    if (rule && past && rule !== past) return { dir: 0, kind: 'mixed', rule, past };
    if (rule && past) return { dir: rule, kind: 'both', rule, past };
    if (rule || past) return { dir: rule || past, kind: 'one', rule, past };
    return { dir: 0, kind: 'flat', rule, past };
  }

  /** 결론. o = {dir, pct, score, pUp} → {level, d, tone, act, head, why} */
  function decide(o) {
    const lv = level(o.pct, o.dir), d = direction(o.score, o.pUp);
    const help = d.dir * (o.dir === 'kr' ? 1 : -1);       // + 면 앞으로 내게 유리해지는 쪽
    const vague = d.kind === 'mixed' ? '방향 근거가 서로 엇갈려' : '뚜렷한 방향이 없어';
    let act, head, why;
    if (lv > 0) {
      if (help > 0) { act = 'half'; head = '일부는 지금, 나머지는 나눠서'; why = '이미 유리한 수준인데, 앞으로 더 나아지는 쪽 근거가 조금 더 많아요.'; }
      else if (help < 0) { act = 'now'; head = '미루지 말고 지금 보내는 쪽'; why = '지금이 유리한 수준이고, 앞으로는 나빠지는 쪽 근거가 더 많아요.'; }
      else { act = 'now'; head = '보낼 돈이면 지금도 좋은 때'; why = `지금이 유리한 수준이에요. ${vague}, 기다린다고 더 나아진다는 근거는 없어요.`; }
    } else if (lv === 0) {
      if (help > 0) { act = 'later'; head = '나눠 보내되 뒤쪽을 크게'; why = '지금은 보통 수준이고, 앞으로 나아지는 쪽 근거가 더 많아요.'; }
      else if (help < 0) { act = 'early'; head = '나눠 보내되 앞쪽을 크게'; why = '지금은 보통 수준이고, 앞으로 나빠지는 쪽 근거가 더 많아요.'; }
      else { act = 'even'; head = '똑같이 나눠 보내기'; why = `지금은 보통 수준이에요. ${vague}, 날짜를 나누면 한 번에 크게 틀리는 일을 줄일 수 있어요.`; }
    } else if (help > 0) { act = 'wait'; head = '급한 돈만 지금, 나머지는 천천히'; why = '지금은 불리한 수준이고, 앞으로 나아지는 쪽 근거가 더 많아요.'; }
    else { act = 'urgent'; head = '급한 돈만 지금, 나머지는 나눠서'; why = help < 0 ? '지금도 불리한데 앞으로 더 나빠지는 쪽 근거가 더 많아요. 다 미루기보다 여러 번에 나누는 편이 나아요.' : `지금은 불리한 수준이에요. ${vague}, 다 미루기보다 여러 번에 나누는 편이 나아요.`; }
    return { level: lv, name: levelName(lv), d, help, act, head, why, tone: act === 'now' || act === 'half' ? 'g' : act === 'wait' || act === 'urgent' ? 'r' : '' };
  }

  /** 방향을 한 줄 말로 */
  function dirText(d) {
    if (d.kind === 'mixed') return { icon: '⇅', cls: 'mix', t: '근거가 엇갈려요' };
    if (d.kind === 'flat') return { icon: '●', cls: '', t: '뚜렷한 방향 없음' };
    return { icon: d.dir > 0 ? '▲' : '▼', cls: d.dir > 0 ? 'u' : 'd', t: `${d.dir > 0 ? '오르는' : '내리는'} 쪽${d.kind === 'both' ? '' : ' 근거가 조금 더 많음'}` };
  }

  // ── 목표 환율에 닿을 확률 (scripts/downside.py 의 probs · probs_up 과 같은 식) ──
  function ncdf(x) {   // 표준정규 누적분포 (Abramowitz–Stegun 7.1.26, 오차 1.5e-7)
    const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2), z = Math.abs(x) / Math.SQRT2;
    const e = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
    return x >= 0 ? 0.5 * (1 + e) : 0.5 * (1 - e);
  }
  /** 기간 안에 한 번이라도 target 에 닿을 확률(%). last 지금, center 기간 끝 중심값, vol 연 변동성(%), days 거래일 */
  function touch(last, target, center, vol, days) {
    if (!(last > 0 && target > 0 && vol > 0 && days > 0)) return null;
    const sd = vol / 100 / Math.sqrt(252) * Math.sqrt(days), up = target > last;
    const mu = Math.log(center / last) * (up ? -1 : 1), b = Math.log(target / last) * (up ? -1 : 1);   // 위쪽 목표는 뒤집어 같은 식으로
    if (b >= 0) return 100;
    const p = ncdf((b - mu) / sd) + Math.exp(Math.max(-50, Math.min(50, 2 * mu * b / (sd * sd)))) * ncdf((b + mu) / sd);
    return 100 * Math.min(1, p);
  }

  /** fx.json 에서 한 기간(short/mid/long)의 재료를 꺼낸다 */
  function pick(D, hz) {
    const h = D && D.forecast && D.forecast.horizons && D.forecast.horizons[hz];
    const P = D && D.downside && D.downside.pairs && D.downside.pairs.NZD, lab = HZ[hz];
    const row = P && P.scenarios && P.scenarios[0] ? P.scenarios[0].rows.find((r) => r.h === lab) : null;
    const ln = P && P.lean ? P.lean[lab] : null;
    return { h, row, lab, vol: P ? P.vol : null, score: h ? h.score : null, pUp: ln ? ln.p_up : null };
  }
  const of = (D, dir, hz) => { const x = pick(D, hz || 'mid'); return { ...decide({ dir, pct: D.pairs.KRW.pct1y, score: x.score, pUp: x.pUp }), x }; };

  /** 다가오는 금리 회의(가까운 순) + 결과를 기다리는 회의 */
  function meetings(cb, today, n) {
    const out = [], wait = [];
    Object.entries((cb && cb.banks) || {}).forEach(([b, v]) => {
      if (v.pending) wait.push({ b, ...v.pending, bank: v });
      (v.meetings || []).filter((m) => m.date >= today).forEach((m) => out.push({ b, ...m, bank: v }));
    });
    out.sort((a, b) => a.date.localeCompare(b.date));
    // 은행마다 가장 가까운 회의 하나씩 먼저
    const seen = new Set(), first = out.filter((m) => !seen.has(m.b) && seen.add(m.b));
    return { next: first.slice(0, n || 3), wait };
  }

  const api = { HZ, level, levelName, direction, decide, dirText, touch, pick, of, meetings, ncdf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FXDecide = api;
})(typeof window !== 'undefined' ? window : globalThis);
