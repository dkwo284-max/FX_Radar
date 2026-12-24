"""NZD/KRW 방향 신호: 요인별 점수(규칙 기반, AI 0회)를 기간별로 합산한다.

- 예측이 아니라 '지금 요인들이 어느 쪽을 가리키는지'의 요약이다. 목표 환율은 내지 않는다.
- 요인 점수는 -2 ~ +2 (+ = NZD/KRW 상승 쪽 = 원화 대비 뉴질랜드달러 강세).
- 달러·위험선호처럼 방향이 고정돼 있지 않은 요인은 최근 1년의 실제 관계(주간 수익률 상관)로 부호를 정하고,
  관계가 약하면(|상관| < 0.15) 중립으로 둔다.
- 받지 못한 보조 데이터의 요인은 빼고 계산한다(화면에 '데이터 없음').
"""
from __future__ import annotations

import math
import statistics
from datetime import date, timedelta

Series = list[tuple[str, float]]

HORIZONS = {"short": {"label": "1–2주", "days": 10}, "mid": {"label": "1–3개월", "days": 63}, "long": {"label": "6–12개월", "days": 250}}
# 기간별 요인 가중치 (0 = 그 기간에는 쓰지 않음)
WEIGHTS = {
    "momentum": {"short": 3, "mid": 2, "long": 1},
    "position": {"short": 1, "mid": 1, "long": 3},
    "rates":    {"short": 0, "mid": 3, "long": 3},
    "usd":      {"short": 2, "mid": 2, "long": 0},
    "risk":     {"short": 2, "mid": 1, "long": 0},
    "dairy":    {"short": 0, "mid": 1, "long": 1},
    "korea":    {"short": 0, "mid": 1, "long": 1},
    "policy":   {"short": 1, "mid": 3, "long": 2},
    "fed":      {"short": 1, "mid": 1, "long": 1},
}
GROUPS = {"momentum": "추세·위치", "position": "추세·위치", "rates": "금리 차와 중앙은행", "usd": "달러·위험 선호",
          "risk": "달러·위험 선호", "dairy": "원자재·교역", "korea": "원자재·교역",
          "policy": "금리 차와 중앙은행", "fed": "달러·위험 선호"}
GUIDE_MAX = 75       # 가이던스·예상치는 다음 결정까지만 유효. 회의 일정이 빠져 있어도 이보다 오래되면 쓰지 않음(일)
BIAS_P = 0.4         # 예상치(exp)가 없는 회의에서 '인상·인하 쪽' 가이던스가 실제 0.25%p 움직임으로 이어질 확률로 둔 값
BIAS = {"hike": 1, "hold": 0, "cut": -1}


def clamp(v: float, lo: float = -2, hi: float = 2) -> float:
    return max(lo, min(hi, v))


def pct_change(s: Series, n: int) -> float | None:
    """n 거래일 전 대비 변화율(%)."""
    return (s[-1][1] / s[-1 - n][1] - 1) * 100 if len(s) > n and s[-1 - n][1] else None


def ma(s: Series, n: int) -> float:
    return statistics.fmean(v for _, v in s[-n:])


def pct_rank(xs: list[float], v: float) -> float:
    return 100 * sum(1 for x in xs if x <= v) / len(xs) if xs else 50.0


def weekly_corr(a: Series, b: Series, weeks: int = 52) -> float | None:
    """두 계열의 주간(5거래일) 수익률 상관. 날짜가 겹치는 부분만 쓴다."""
    bm = dict(b)
    pts = [(d, v, bm[d]) for d, v in a if d in bm][-(weeks * 5 + 1):]
    ra, rb = [], []
    for i in range(5, len(pts), 5):
        if pts[i - 5][1] and pts[i - 5][2]:
            ra.append(pts[i][1] / pts[i - 5][1] - 1)
            rb.append(pts[i][2] / pts[i - 5][2] - 1)
    if len(ra) < 20:
        return None
    try:
        return statistics.correlation(ra, rb)
    except statistics.StatisticsError:
        return None


# ── 요인 ──────────────────────────────────────────────────────

def f_momentum(k: Series, hz: str) -> dict:
    last = k[-1][1]
    if hz == "short":
        c5, c20 = pct_change(k, 5) or 0, pct_change(k, 20) or 0
        s = clamp(c5 / 0.8) * 0.5 + clamp(c20 / 1.5) * 0.5
        why = f"최근 1주 {c5:+.1f}%, 1개월 {c20:+.1f}%"
    elif hz == "mid":
        m21, m63 = ma(k, 21), ma(k, 63)
        s = (1 if m21 > m63 else -1) + (1 if last > m63 else -1)
        why = f"30일 평균이 90일 평균 {'위' if m21 > m63 else '아래'}, 현재가는 90일 평균 대비 {(last / m63 - 1) * 100:+.1f}%"
    else:
        m200 = ma(k, min(200, len(k)))
        d = (last / m200 - 1) * 100
        s = clamp(d / 3)
        why = f"200일 평균 대비 {d:+.1f}%"
    return {"score": round(clamp(s), 2), "why": why + (" → 추세가 이어지는 쪽" if abs(s) >= 0.5 else " → 뚜렷한 추세 없음")}


def f_position(k: Series, hz: str) -> dict:
    """평균 회귀: 범위의 끝에 가까울수록 반대 방향 점수."""
    n = 250 if hz != "long" else len(k)
    p = pct_rank([v for _, v in k[-n:]], k[-1][1])
    s = 2 if p <= 5 else 1 if p <= 20 else -2 if p >= 95 else -1 if p >= 80 else 0
    span = "1년" if hz != "long" else "2년"
    side = f"하위 {max(1, round(p))}%" if p < 50 else f"상위 {max(1, round(100 - p))}%"
    return {"score": s, "why": f"{span} 범위에서 {side} 위치" + (" → 되돌림(반등) 여지" if s > 0 else " → 되돌림(하락) 여지" if s < 0 else " → 범위 중간"), "value": round(p, 1)}


def f_rates(rates: dict | None) -> dict | None:
    """3개월 금리 차(뉴질랜드 − 한국). 금리가 높고 차이가 벌어지는 통화가 대체로 강하다."""
    nz, kr = (rates or {}).get("NZ"), (rates or {}).get("KR")
    if not nz or not kr:
        return None
    km = dict(kr)
    diff = [(d, v - km[d]) for d, v in nz if d in km]
    if len(diff) < 7:
        return None
    now, ago = diff[-1][1], diff[-7][1]
    s = (1 if now > 0.5 else -1 if now < -0.5 else 0) + (1 if now - ago > 0.25 else -1 if now - ago < -0.25 else 0)
    return {"score": s, "value": round(now, 2), "asof": diff[-1][0],
            "why": f"3개월 금리({diff[-1][0]} 기준) 뉴질랜드 {nz[-1][1]:.2f}% − 한국 {km[diff[-1][0]]:.2f}% = {now:+.2f}%p, 6개월 전보다 {now - ago:+.2f}%p"
                   + (" → 뉴질랜드달러에 유리" if s > 0 else " → 원화에 유리" if s < 0 else " → 차이 작음")}


def _cal_end(asof: str, days: int) -> date:
    return date.fromisoformat(asof) + timedelta(days=round(days * 7 / 5))   # 거래일 → 달력일(대략)


def expected_move(bank: dict, start: date, end: date) -> tuple[float, list[str]]:
    """start 이후 end 까지 잡힌 회의의 예상 금리 변화(%p) 합계와 근거 문구."""
    tot, notes = 0.0, []
    for m in bank.get("meetings", []):
        try:
            d = date.fromisoformat(m["date"])
        except (KeyError, ValueError):
            continue
        if not (start < d <= end):
            continue
        if m.get("exp") is not None:
            x = float(m["exp"])
            notes.append(f"{d.month}/{d.day} {x:+.2f}%p" + (f"({m['exp_note']})" if m.get("exp_note") else ""))
        else:
            x = BIAS.get(bank.get("bias", "hold"), 0) * 0.25 * BIAS_P
            if x:
                notes.append(f"{d.month}/{d.day} {'인상' if x > 0 else '인하'} 쪽 가이던스")
        tot += x
    return tot, notes


def guide_gap(cb: dict | None, bank: str, asof: str) -> str | None:
    """이 은행의 가이던스·예상치를 지금 쓰면 안 되는 까닭(써도 되면 None).

    가이던스는 '그 결정에서 다음 결정까지'만 맞는 말이다. 그래서 날수가 아니라 결정을 기준으로 본다."""
    b = ((cb or {}).get("banks") or {}).get(bank)
    if not b or b.get("rate") is None:
        return "기준금리 자료가 없음"
    name = {"nz": "뉴질랜드", "kr": "한국", "us": "미국"}.get(bank, bank)
    last = (b.get("last") or {}).get("date") or ""
    passed = [m.get("date", "") for m in b.get("meetings") or [] if last and last < m.get("date", "") < asof]
    wait = (b.get("pending") or {}).get("date") or (min(passed) if passed else None)
    if wait:
        return f"{name} {int(wait[5:7])}/{int(wait[8:10])} 금리 회의 결과를 아직 반영하지 못함"
    try:
        g = date.fromisoformat(str(b.get("guidance_at") or cb.get("generated_at"))[:10])
    except ValueError:
        return f"{name} 가이던스 날짜를 알 수 없음"
    if last and g.isoformat() < last:
        return f"{name} {int(last[5:7])}/{int(last[8:10])} 결정 뒤에 나온 가이던스를 아직 적지 못함"
    age = (date.fromisoformat(asof) - g).days
    return f"{name} 가이던스가 {age}일 전 것" if age > GUIDE_MAX else None


def _skip(gaps: list[str | None]) -> dict | None:
    why = " · ".join(g for g in gaps if g)
    return {"score": None, "why": f"{why} → 계산에서 뺐습니다"} if why else None


def f_policy(cb: dict | None, asof: str, days: int) -> dict | None:
    """앞으로 기간 안에 잡힌 RBNZ·한국은행 회의의 예상 결정 → 뉴질랜드−한국 정책금리 차가 어떻게 바뀔지."""
    if not cb:
        return None
    skip = _skip([guide_gap(cb, "nz", asof), guide_gap(cb, "kr", asof)])   # 한쪽만 알고 차이를 셈하면 틀리므로 둘 다 있어야 함
    if skip:
        return skip
    nz, kr = cb["banks"]["nz"], cb["banks"]["kr"]
    start, end = date.fromisoformat(asof), _cal_end(asof, days)
    dn, wn = expected_move(nz, start, end)
    dk, wk = expected_move(kr, start, end)
    d = dn - dk
    s = round(clamp(d / 0.25), 2)
    now = nz["rate"] - kr["rate"]
    why = (f"정책금리 뉴질랜드 {nz['rate']:.2f}% − 한국 {kr['rate']:.2f}% = {now:+.2f}%p. "
           f"{end.month}/{end.day}까지 예상: 뉴질랜드 {dn:+.2f}%p" + (f" ({', '.join(wn)})" if wn else " (회의 없음·동결 쪽)")
           + f", 한국 {dk:+.2f}%p" + (f" ({', '.join(wk)})" if wk else " (회의 없음·동결 쪽)")
           + f" → 차이 {d:+.2f}%p" + (" → 뉴질랜드달러에 유리" if s >= 0.25 else " → 원화에 유리" if s <= -0.25 else " → 거의 비슷"))
    return {"score": s, "value": round(d, 3), "asof": min(str(b.get("guidance_at") or cb.get("generated_at"))[:10] for b in (nz, kr)), "why": why}


def f_fed(cb: dict | None, k: Series, usd: Series | None, asof: str, days: int, long: bool = False) -> dict | None:
    """연준의 예상 금리 변화 → 달러 방향 → 최근 1년 NZD/KRW 와 달러의 실제 관계로 부호를 정함."""
    if not cb or not usd:
        return None
    skip = _skip([guide_gap(cb, "us", asof)])
    if skip:
        return skip
    us = cb["banks"]["us"]
    start, end = date.fromisoformat(asof), _cal_end(asof, days)
    du, notes = expected_move(us, start, end)
    dots = (us.get("dots") or {}).get("median") or {}
    if long and str(end.year) in dots:   # 6–12개월은 점도표 중앙값(그해 말)과 지금 금리의 차이
        du = float(dots[str(end.year)]) - float(us["rate"])
        notes = [f"점도표 {us['dots'].get('asof', '')} 중앙값 {end.year}년 말 {dots[str(end.year)]}%"]
    c = weekly_corr(k, usd)
    base = f"연준 {us.get('rate_label') or us['rate']} · {end.month}/{end.day}까지 예상 {du:+.2f}%p" + (f" ({', '.join(notes)})" if notes else "")
    if c is None:
        return None
    if abs(c) < 0.15:
        return {"score": 0, "value": round(du, 3), "corr": round(c, 2), "why": base + f" · 최근 1년 NZD/KRW 와 달러의 관계가 약함(상관 {c:+.2f}) → 중립"}
    s = clamp(du / 0.25) * (1 if c > 0 else -1) * min(1.0, abs(c) / 0.5)
    return {"score": round(s, 2), "value": round(du, 3), "corr": round(c, 2),
            "why": base + f" · 금리 인상은 대체로 달러 강세 → 최근 1년 NZD/KRW 는 달러와 {'같은' if c > 0 else '반대'} 방향(상관 {c:+.2f})"}


def f_linked(k: Series, other: Series | None, name: str, days: int, scale: float) -> dict | None:
    """다른 지표의 최근 움직임 × 최근 1년 NZD/KRW 와의 실제 관계."""
    if not other or len(other) <= days:
        return None
    c = weekly_corr(k, other)
    mv = pct_change(other, days)
    if c is None or mv is None:
        return None
    if abs(c) < 0.15:
        return {"score": 0, "value": round(mv, 2), "corr": round(c, 2), "why": f"{name} {days}거래일 {mv:+.1f}% · 최근 1년 NZD/KRW 와의 관계가 약함(상관 {c:+.2f}) → 중립"}
    s = clamp(mv / scale) * (1 if c > 0 else -1) * min(1.0, abs(c) / 0.5)  # 관계가 약할수록 점수도 작게
    rel = ("같은 방향" if c > 0 else "반대 방향") + ("으로 약하게 움직임" if abs(c) < 0.3 else "으로 움직임")
    return {"score": round(s, 2), "value": round(mv, 2), "corr": round(c, 2),
            "why": f"{name} {days}거래일 {mv:+.1f}% · 최근 1년 NZD/KRW 와 {rel}(상관 {c:+.2f})"}


def factors(k: Series, extra: dict, hz: str) -> dict:
    d = 20 if hz == "short" else 60
    out = {
        "momentum": f_momentum(k, hz),
        "position": f_position(k, hz),
        "rates": f_rates(extra.get("rates")),
        "usd": f_linked(k, extra.get("usd"), "달러 지수(유로·엔·파운드 대비)", d, 2.0),
        "risk": f_linked(k, extra.get("spx"), "미국 주식(S&P 500)", d, 4.0),
        "dairy": f_linked(k, extra.get("milk"), "유제품 선물(미국 Class III, 참고 지표)", 60, 8.0),
        "korea": f_linked(k, extra.get("kospi"), "코스피", 60, 8.0),
        "policy": f_policy(extra.get("cb"), k[-1][0], HORIZONS[hz]["days"]),
        "fed": f_fed(extra.get("cb"), k, extra.get("usd"), k[-1][0], HORIZONS[hz]["days"], long=hz == "long"),
    }
    return {name: f for name, f in out.items() if WEIGHTS[name][hz]}


def label(x: float) -> str:
    return "상승 우세" if x >= 0.35 else "약한 상승" if x >= 0.12 else "하락 우세" if x <= -0.35 else "약한 하락" if x <= -0.12 else "중립"


def combine(fs: dict, hz: str) -> dict:
    live = {n: f for n, f in fs.items() if f and f.get("score") is not None}
    wsum = sum(WEIGHTS[n][hz] * 2 for n in live)
    x = sum(WEIGHTS[n][hz] * f["score"] for n, f in live.items()) / wsum if wsum else 0.0
    up = sum(1 for f in live.values() if f["score"] >= 0.5)
    dn = sum(1 for f in live.values() if f["score"] <= -0.5)
    return {"score": round(x, 3), "label": label(x), "up": up, "down": dn, "neutral": len(live) - up - dn,
            "missing": [n for n in fs if n not in live]}


def band(k: Series, days: int) -> dict:
    """과거 1년 일간 변동성으로 본 앞으로의 범위(68%·90%). 방향이 아니라 불확실성의 크기."""
    vals = [v for _, v in k[-251:]]
    rets = [math.log(b / a) for a, b in zip(vals, vals[1:]) if a and b]
    sd = statistics.pstdev(rets) * math.sqrt(days) if len(rets) > 20 else 0.0
    last = k[-1][1]
    return {"days": days, "lo68": round(last * math.exp(-sd), 1), "hi68": round(last * math.exp(sd), 1),
            "lo90": round(last * math.exp(-1.645 * sd), 1), "hi90": round(last * math.exp(1.645 * sd), 1)}


def backtest(k: Series, hz: str, step: int = 5) -> dict | None:
    """가격만으로 계산되는 요인(추세·위치)의 과거 적중률. 중립 신호는 세지 않는다."""
    h = HORIZONS[hz]["days"]
    hit = n = 0
    for i in range(260, len(k) - h, step):
        past = k[: i + 1]
        fs = {"momentum": f_momentum(past, hz), "position": f_position(past, hz)}
        x = sum(WEIGHTS[m][hz] * f["score"] for m, f in fs.items()) / sum(WEIGHTS[m][hz] * 2 for m in fs)
        if abs(x) < 0.12:
            continue
        n += 1
        hit += (k[i + h][1] > k[i][1]) == (x > 0)
    return {"n": n, "hit": hit, "rate": round(100 * hit / n, 1)} if n >= 12 else None


def update_log(log: list, today: str, k: Series, result: dict) -> tuple[list, dict]:
    """실제 신호 기록: 오늘 신호를 남기고, 기간이 지난 기록을 채점한다."""
    dates = [d for d, _ in k]
    price = dict(k)
    log = [dict(e) for e in log][-600:]
    for e in log:
        if e.get("ok") is None and e["date"] in price:
            i = dates.index(e["date"])
            if i + e["days"] < len(dates):
                e["ok"] = (k[i + e["days"]][1] > e["rate"]) == (e["dir"] > 0)
    if today in price and not any(e["date"] == today for e in log):
        for hz, r in result.items():
            if r["label"] != "중립":
                log.append({"date": today, "hz": hz, "days": HORIZONS[hz]["days"], "dir": 1 if r["score"] > 0 else -1, "rate": k[-1][1], "ok": None})
    stats = {}
    for hz in HORIZONS:
        done = [e for e in log if e["hz"] == hz and e.get("ok") is not None]
        stats[hz] = {"n": len(done), "hit": sum(1 for e in done if e["ok"]), "open": sum(1 for e in log if e["hz"] == hz and e.get("ok") is None)}
    return log, stats


def build(k: Series, extra: dict, prev_log: list | None = None, prev_hist: list | None = None) -> dict:
    out, res = {}, {}
    for hz, meta in HORIZONS.items():
        fs = factors(k, extra, hz)
        c = combine(fs, hz)
        res[hz] = c
        out[hz] = {"name": meta["label"], "days": meta["days"], **c, "band": band(k, meta["days"]), "backtest": backtest(k, hz) if hz != "long" else None,
                   "factors": [{"id": n, "group": GROUPS[n], "weight": WEIGHTS[n][hz], **(f or {"score": None, "why": "데이터를 받지 못해 계산에서 뺐습니다"})} for n, f in fs.items()]}
    log, stats = update_log(prev_log or [], k[-1][0], k, res)
    for hz in out:
        out[hz]["live"] = stats[hz]
    # 요인 변화 추적용: 날짜별 요인 점수(하루 한 줄, 최근 45일)
    snap = {"date": k[-1][0], "h": {hz: {"label": v["label"], "f": {f["id"]: f["score"] for f in v["factors"]}} for hz, v in out.items()}}
    hist = [h for h in (prev_hist or []) if h.get("date") != snap["date"]][-44:] + [snap]
    return {"asof": k[-1][0], "horizons": out, "log": log, "hist": hist}
