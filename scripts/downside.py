"""앞으로 오르내릴 확률: NZD/KRW·USD/KRW 가 기간 안에 지금보다 ±2·4·6·8% 에 '한 번이라도 닿을' 확률과
기간 끝에 그 너머에 있을 확률(위·아래 각각), 기간 끝에 지금보다 높을 확률. 금리 시나리오(기본·한은 인상·RBNZ 인상·연준 인상)별로 중심이 어떻게 움직이는지 함께.

- 흔들림 크기: 최근 1년 일간 로그 수익률의 표준편차(전망의 68%·90% 범위와 같은 기준).
- 중심 이동: (금리 차의 예상 변화, %p) × β. β 는 과거 월별 데이터로 추정한 '금리 차가 1%p 바뀐 달에 환율이 평균 몇 % 움직였나'.
  관계가 통계적으로 의미 없으면(β 의 |t| < 2) 금리 효과를 0으로 두고 화면에 그 사실을 표시한다(방향이 엉뚱한 잡음을 예측처럼 보이지 않게).
- 확률은 로그정규·무작위 보행 가정. 위기 때처럼 큰 움직임은 실제로 더 자주 일어난다(꼬리 위험 과소평가).
AI 0회, 규칙 계산만.
"""
from __future__ import annotations

import math
import statistics
from datetime import date

from forecast import WEIGHTS, _cal_end, expected_move, f_momentum, f_position, guide_gap

LEVELS = [2, 4, 6, 8]                                       # 지금보다 몇 % 아래
HZ = [("1개월", 21), ("3개월", 63), ("6개월", 126)]          # 거래일
PAIRS = {"NZD": ("nz", "kr"), "USD": ("us", "kr")}          # 통화쌍 → (앞 통화 은행, 원화 은행)
SCENARIOS = [("base", "기본", {}), ("kr", "한은 +0.25%p", {"kr": 0.25}),
             ("nz", "RBNZ +0.25%p", {"nz": 0.25}), ("us", "연준 +0.25%p", {"us": 0.25})]


def ncdf(x: float) -> float:
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def month_end(series: list[tuple[str, float]]) -> list[tuple[str, float]]:
    """일별 [(YYYY-MM-DD, 값)] → 월말 값 [(YYYY-MM, 값)]."""
    out: dict[str, float] = {}
    for d, v in series:
        out[d[:7]] = v
    return sorted(out.items())


def ols(xs: list[float], ys: list[float]) -> dict | None:
    n = len(xs)
    if n < 36:
        return None
    mx, my = sum(xs) / n, sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    if sxx <= 0:
        return None
    b = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    a = my - b * mx
    res = [y - a - b * x for x, y in zip(xs, ys)]
    s2 = sum(r * r for r in res) / (n - 2)
    se = math.sqrt(s2 / sxx)
    sst = sum((y - my) ** 2 for y in ys)
    return {"beta": round(b, 3), "t": round(b / se, 2) if se else 0.0, "r2": round(1 - sum(r * r for r in res) / sst, 3) if sst else 0.0, "n": n}


def calibrate(fx_month: list[tuple[str, float]], rate_a: list[tuple[str, float]], rate_b: list[tuple[str, float]]) -> dict | None:
    """월별 환율 변화(%) ~ 월별 금리 차(a − b) 변화(%p). β = 금리 차 1%p 변화당 환율 변화 %."""
    ra, rb, fx = dict(rate_a), dict(rate_b), dict(fx_month)
    months = sorted(m for m in fx if m in ra and m in rb)
    xs, ys = [], []
    for p, c in zip(months, months[1:]):
        if fx[p] <= 0 or fx[c] <= 0:
            continue
        xs.append((ra[c] - rb[c]) - (ra[p] - rb[p]))
        ys.append(100 * math.log(fx[c] / fx[p]))
    r = ols(xs, ys)
    if not r:
        return None
    r["from"], r["to"] = months[0], months[-1]
    r["strength"] = "보통" if abs(r["t"]) >= 3 else "약함" if abs(r["t"]) >= 2 else "매우 약함"
    return r


def daily_vol(series: list[tuple[str, float]]) -> float:
    vals = [v for _, v in series[-251:]]
    rets = [math.log(b / a) for a, b in zip(vals, vals[1:]) if a and b]
    return statistics.pstdev(rets) if len(rets) > 20 else 0.0


def probs(mu: float, sd: float, x: float) -> tuple[float, float]:
    """로그 기준 중심 mu, 표준편차 sd 일 때 (기간 중 한 번이라도 −x% 아래에 닿을 확률, 기간 끝에 그 아래일 확률)."""
    b = math.log(1 - x / 100)
    if sd <= 0:
        end = 1.0 if mu <= b else 0.0
        return end, end
    end = ncdf((b - mu) / sd)
    # 드리프트가 있는 브라운 운동의 최솟값 분포(반사 원리)
    touch = end + math.exp(max(-50.0, min(50.0, 2 * mu * b / (sd * sd)))) * ncdf((b + mu) / sd)
    return min(1.0, touch), end


def has_meeting(bank: dict | None, start: date, end: date) -> bool:
    if not bank or not bank.get("meetings"):
        return True
    for m in bank["meetings"]:
        try:
            if start < date.fromisoformat(m["date"]) <= end:
                return True
        except (KeyError, ValueError):
            continue
    return False


def probs_up(mu: float, sd: float, x: float) -> tuple[float, float]:
    """기간 중 한 번이라도 +x% 위에 닿을 확률, 기간 끝에 그 위에 있을 확률 (아래쪽 공식을 뒤집어 씀)."""
    return probs(-mu, sd, 100 * (1 - 1 / (1 + x / 100)))   # ln(1+x) = −ln(1−y) 인 y 로 바꿔 대칭 이용


# ── 과거에서 확률 기울기: A. 비슷한 과거 상황, B. 신호 점수 보정 (지난 약 20년 일별 환율) ──
HZ_MAP = {21: "short", 63: "mid", 126: "long"}            # 기간 → 전망 모델의 가격 요인 설정
POS_BINS = [(0, 5), (5, 20), (20, 50), (50, 80), (80, 95), (95, 101)]
SCORE_BINS = [(-9, -0.5), (-0.5, -0.12), (-0.12, 0.12), (0.12, 0.5), (0.5, 9)]


def ninv(p: float) -> float:
    lo, hi = -8.0, 8.0
    for _ in range(80):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if ncdf(mid) < p else (lo, mid)
    return (lo + hi) / 2


def pos_pct(vals: list[float]) -> float:
    last = vals[-1]
    return 100 * sum(1 for v in vals if v <= last) / len(vals)


def state(series: list[tuple[str, float]]) -> dict:
    """지금 상태: 1년(251일) 범위 안 위치(%)와 최근 30거래일 변화(%)."""
    vals = [v for _, v in series[-251:]]
    r30 = 100 * (series[-1][1] / series[-31][1] - 1) if len(series) > 31 else 0.0
    return {"pos": pos_pct(vals), "r30": r30}


def pos_bin(p: float) -> int:
    return next(i for i, (a, b) in enumerate(POS_BINS) if a <= p < b)


def mom_bin(r30: float) -> int:
    return 0 if r30 < -2 else 2 if r30 > 2 else 1


def score_of(series: list[tuple[str, float]], days: int) -> float:
    """전망 모델의 가격 요인(추세·위치)만으로 낸 점수 −1~+1 (backtest 와 같은 식)."""
    hz = HZ_MAP[days]
    past = series[-(502 if hz == "long" else 260):]
    fs = {"momentum": f_momentum(past, hz)["score"], "position": f_position(past, hz)["score"]}
    return sum(WEIGHTS[m][hz] * v for m, v in fs.items()) / sum(WEIGHTS[m][hz] * 2 for m in fs)


def score_bin(x: float) -> int:
    return next(i for i, (a, b) in enumerate(SCORE_BINS) if a <= x < b)


def _cell() -> dict:
    return {"n": 0, "up": 0, "ep": 0, "r": []}


def history_tables(daily: list[tuple[str, float]]) -> dict:
    """긴 일별 환율로 기간별 조건부 표: 상태(위치×30일 추세)·위치만·신호 점수 구간별로 h일 뒤에 올랐던 비율과 변화율 분위."""
    vals = [v for _, v in daily]
    out = {}
    for days in (d for _, d in HZ):
        cells: dict[str, dict] = {}
        last_i: dict[str, int] = {}
        for i in range(520, len(daily) - days):
            seg = daily[i - 519:i + 1]
            st = state(seg)
            ret = 100 * (vals[i + days] / vals[i] - 1)
            keys = [f"s{pos_bin(st['pos'])}{mom_bin(st['r30'])}", f"p{pos_bin(st['pos'])}"]
            if i % 3 == 0:   # 점수 계산은 무거워서 3일에 하루만
                keys.append(f"x{score_bin(score_of(seg, days))}")
            for k in keys:
                c = cells.setdefault(k, _cell())
                c["n"] += 1
                c["up"] += ret > 0
                c["r"].append(ret)
                if i - last_i.get(k, -10 ** 9) > days:   # 앞 사례와 기간이 겹치지 않으면 '다른 시기'
                    c["ep"] += 1
                last_i[k] = i
        for c in cells.values():
            r = sorted(c.pop("r"))
            q = lambda f: round(r[min(len(r) - 1, int(f * len(r)))], 2)   # noqa: E731
            c.update({"p10": q(0.1), "p50": q(0.5), "p90": q(0.9)})
        out[str(days)] = cells
    return {"from": daily[0][0], "to": daily[-1][0], "days": len(daily), "cells": out}


def lean(series: list[tuple[str, float]], tables: dict | None, days: int) -> dict | None:
    """지금 상태로 표를 찾아 '기간 끝에 오를 확률'. A(비슷한 상황)와 B(신호 점수)를 각각, 그리고 둘의 평균."""
    if not tables or str(days) not in tables.get("cells", {}):
        return None
    cells, st = tables["cells"][str(days)], state(series)
    a = cells.get(f"s{pos_bin(st['pos'])}{mom_bin(st['r30'])}")
    a_kind = "위치+추세"
    if not a or a["ep"] < 5:   # 같은 상황이 서로 다른 시기 5번도 없으면 위치만으로
        a, a_kind = cells.get(f"p{pos_bin(st['pos'])}"), "위치"
    x = score_of(series, days)
    b = cells.get(f"x{score_bin(x)}")
    lap = lambda c: (c["up"] + 1) / (c["n"] + 2) if c and c["n"] else None   # noqa: E731  표본이 적으면 50% 쪽으로
    pa, pb = lap(a), lap(b)
    ps = [p for p in (pa, pb) if p is not None]
    if not ps:
        return None
    pick = lambda c: {k: c[k] for k in ("n", "up", "ep", "p10", "p50", "p90")} if c else None   # noqa: E731
    return {"p_up": round(100 * sum(ps) / len(ps), 1), "a": {"p": round(100 * pa, 1) if pa else None, "kind": a_kind, **(pick(a) or {})},
            "b": {"p": round(100 * pb, 1) if pb else None, "score": round(x, 2), **(pick(b) or {})},
            "pos": round(st["pos"], 1), "r30": round(st["r30"], 2)}


def build(spot: dict[str, list[tuple[str, float]]], calib: dict[str, dict | None], cb: dict | None, asof: str) -> dict:
    """spot: {"NZD": [(날짜, 원)], "USD": [(날짜, 원)]}. calib: {"NZD": calibrate(...), "USD": ...}."""
    banks = (cb or {}).get("banks") or {}
    ok = {b for b in banks if guide_gap(cb, b, asof) is None}
    out: dict = {"asof": asof, "levels": LEVELS, "horizons": [h for h, _ in HZ], "pairs": {}}
    for pair, (a, bk) in PAIRS.items():
        s = spot.get(pair) or []
        if len(s) < 60:
            continue
        last, vol, cal = s[-1][1], daily_vol(s), calib.get(pair)
        beta = cal["beta"] if cal else 0.0
        damp = 1.0 if cal and abs(cal["t"]) >= 2 else 0.0   # 통계적으로 의미 있는 관계(|t| ≥ 2)가 없으면 금리 효과를 넣지 않음
        start = date.fromisoformat(asof)
        tables = (calib.get("tables") or {}).get(pair)
        leans = {days: lean(s, tables, days) for _, days in HZ}
        scen_out = []
        for key, label, extra in SCENARIOS:
            if key not in ("base", "kr", a):
                continue   # NZD 표에는 연준, USD 표에는 RBNZ 시나리오가 의미 없음
            rows = []
            for hname, days in HZ:
                end = _cal_end(asof, days)
                both = a in ok and bk in ok                   # 한쪽만 알고 금리 차를 셈하면 틀리므로 둘 다 최신일 때만
                da = expected_move(banks[a], start, end)[0] if both else 0.0
                db = expected_move(banks[bk], start, end)[0] if both else 0.0
                # 추가 인상은 기간 안에 그 은행 회의가 있을 때만(회의 정보가 없으면 그대로 더함)
                da += extra.get(a, 0.0) if has_meeting(banks.get(a), start, end) else 0.0
                db += extra.get(bk, 0.0) if has_meeting(banks.get(bk), start, end) else 0.0
                dd = da - db                                  # 금리 차(앞 통화 − 원화)의 예상 변화 %p
                sd = vol * math.sqrt(days)
                ln = leans.get(days)
                base_mu = sd * ninv(ln["p_up"] / 100) if ln else 0.0   # 과거 근거로 기운 중심(기간 끝에 오를 확률이 p_up 이 되게)
                mu = base_mu + beta * dd * damp / 100                 # + 금리 시나리오 효과(의미 있을 때만)
                p = [probs(mu, sd, x) for x in LEVELS]
                q = [probs_up(mu, sd, x) for x in LEVELS]
                p_up = 1 - ncdf(-mu / sd) if sd > 0 else (1.0 if mu > 0 else 0.0)
                rows.append({"h": hname, "days": days, "dd": round(dd, 3), "center": round(last * math.exp(mu), 2), "shift": round(100 * mu, 2),
                             "touch": [round(100 * t, 1) for t, _ in p], "end": [round(100 * e, 1) for _, e in p],
                             "up_touch": [round(100 * t, 1) for t, _ in q], "up_end": [round(100 * e, 1) for _, e in q],
                             "p_up": round(100 * p_up, 1), "lo90": round(last * math.exp(mu - 1.645 * sd), 1), "hi90": round(last * math.exp(mu + 1.645 * sd), 1)})
            scen_out.append({"key": key, "label": label, "rows": rows})
        out["pairs"][pair] = {"last": round(last, 2), "date": s[-1][0], "vol": round(100 * vol * math.sqrt(252), 1),
                              "lean": {h: leans[d] for h, d in HZ}, "hist": {k: tables[k] for k in ("from", "to", "days")} if tables else None,
                              "targets": [round(last * (1 - x / 100), 1) for x in LEVELS], "targets_up": [round(last * (1 + x / 100), 1) for x in LEVELS], "calib": cal, "damp": damp, "scenarios": scen_out}
    out["cb_used"] = {"nz", "kr"} <= ok
    return out
