"""NZD/KRW 시나리오(은행 전망·완만·뚜렷·극단)가 과거에 얼마나 있던 크기인지 센다 (AI 0회) → web/data/scenario.json

가정(NZD/USD × USD/KRW)은 web/notes/scenarios.json 에 사람이 적고, 여기서는 기록만 센다. 확률을 예측하지 않는다.
  near   지금에서 가장 가까운 끝. '닿음'은 이 값에 한 번이라도 닿은 것
  touch  1999년부터 모든 날을 출발점으로 잡아, 1년(250거래일) 안에 지금~near 만큼 움직인 비율(%)
  both   같은 1년에 NZD/USD 와 USD/KRW 가 둘 다 그만큼 움직인 비율과 그 해들
  last   환율이 마지막으로 near 에 있던 날
  corr   NZD/USD 와 USD/KRW 의 1년 변화가 함께 움직인 정도(음수 = NZ달러와 원화가 같이 세지고 약해짐), y1 = 지금의 1년 변화
  why    하락의 이유로 꼽히는 넷(한국 수출 급증, 두 나라 수출 증가율 차이, 한국 외환보유액 증가, 금리 차 축소)이 컸던 달에
         그해(same)와 그다음 해(next)에 환율이 내린 비율. 기준(cut)은 상위 20%(금리 차는 −1%p), base 는 모든 달의 비율.
         all 은 셋이 함께일 때(한국 수출 10% 넘게 증가, 증가율 차이 상위 20%, 보유액 증가). avg 는 환율의 평균 변화(%)
         next 가 base 와 비슷하면 이미 벌어진 일의 설명일 뿐 앞날을 알려 주지는 못했다는 뜻이다
  like   1년 최저 5% 안이면서 반년 새 10% 넘게 내렸던 첫날과 그 뒤 1년
원화가 자유롭게 움직인 것은 1997-12-16 부터이고, 외환위기 회복기를 빼려고 1999년부터 센다. 자료를 못 받으면 옛 파일을 그대로 둔다.
"""
from __future__ import annotations

import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

from usd_gauge import FRED, get, parse_csv

ROOT = Path(__file__).resolve().parent.parent
FX = ROOT / "web" / "data" / "fx.json"
NOTES = ROOT / "web" / "notes" / "scenarios.json"
OUT = ROOT / "web" / "data" / "scenario.json"
START, YEAR, HALF = "1999-01-01", 250, 125


def won(s: dict) -> tuple[float, float]:
    """가정 둘을 곱한 원화 범위(낮은 값, 높은 값)"""
    return s["nu"][0] * s["uk"][0], s["nu"][1] * s["uk"][1]


def near(lo: float, hi: float, now: float) -> float:
    """지금에서 가장 가까운 끝. 이미 범위 안이면 지금 값"""
    return hi if now > hi else lo if now < lo else now


def groups(ix: list[int], gap: int) -> list[list[int]]:
    """gap 보다 넘게 떨어진 날끼리는 다른 시기로 묶는다"""
    out: list[list[int]] = []
    for i in ix:
        if out and i - out[-1][-1] <= gap:
            out[-1].append(i)
        else:
            out.append([i])
    return out


def touch(v: list[float], move: float) -> float:
    """모든 날에서 출발해 1년 안에 move(예: -0.05) 이상 움직인 비율"""
    hit, n = 0, len(v) - YEAR
    for i in range(n):
        w = v[i + 1:i + YEAR + 1]
        m = min(w) if move < 0 else max(w)
        hit += (m / v[i] - 1 <= move) if move < 0 else (m / v[i] - 1 >= move)
    return round(100 * hit / n, 1)


def both(nu: list[float], uk: list[float], d: list[str], a: float, b: float) -> dict:
    """1년 뒤 NZD/USD 는 a 만큼, USD/KRW 는 b 만큼(부호 쪽으로) 둘 다 움직인 비율과 끝난 해들"""
    far = lambda x, m: x <= m if m < 0 else x >= m  # noqa: E731
    hit = [i for i in range(YEAR, len(nu)) if far(nu[i] / nu[i - YEAR] - 1, a) and far(uk[i] / uk[i - YEAR] - 1, b)]
    return {"p": round(100 * len(hit) / (len(nu) - YEAR), 1), "yr": sorted({int(d[i][:4]) for i in hit})}


def last_at(d: list[str], v: list[float], x: float, now: float) -> str | None:
    """마지막으로 x 에 있던 날(지금보다 아래면 x 이하, 위면 x 이상)"""
    for k, y in zip(reversed(d), reversed(v)):
        if (y <= x) if x < now else (y >= x):
            return k
    return None


def like(d: list[str], v: list[float]) -> list[dict]:
    """1년 최저 5% 안 + 반년 새 −10% 를 처음 채운 날(앞 시기와 1년 넘게 떨어진 것만)과 그 뒤 1년"""
    ix = []
    for i in range(YEAR, len(v)):
        w = v[i - YEAR:i + 1]
        if v[i] / v[i - HALF] - 1 <= -0.10 and sum(x <= v[i] for x in w) / len(w) <= 0.05:
            ix.append(i)
    out = []
    for g in groups(ix, YEAR):
        i = g[0]
        w = v[i:i + YEAR + 1]
        full = i + YEAR < len(v)
        out.append({"d": d[i], "v": round(v[i], 1), "min": round(100 * (min(w) / v[i] - 1), 1),
                    "y1": round(100 * (v[i + YEAR] / v[i] - 1), 1) if full else None})
    return out


def months(d: list[str], v: list[float]) -> dict[str, float]:
    s: dict[str, list[float]] = {}
    for k, x in zip(d, v):
        s.setdefault(k[:7], []).append(x)
    return {k: sum(x) / len(x) for k, x in s.items()}


def add(m: str, n: int) -> str:
    i = int(m[:4]) * 12 + int(m[5:7]) - 1 + n
    return f"{i // 12}-{i % 12 + 1:02d}"


def grow(s: dict[str, float], diff: bool = False) -> dict[str, float]:
    """1년 전과 견준 변화(%), diff 면 차이(%p)"""
    return {k: v - s[add(k, -12)] if diff else 100 * (v / s[add(k, -12)] - 1) for k, v in s.items() if add(k, -12) in s}


def avg3(s: dict[str, float]) -> dict[str, float]:
    return {k: (s[k] + s[add(k, -1)] + s[add(k, -2)]) / 3 for k in s if add(k, -1) in s and add(k, -2) in s}


def less(a: dict[str, float], b: dict[str, float]) -> dict[str, float]:
    return {k: a[k] - b[k] for k in a if k in b}


def falls(z: dict[str, float], ks: list[str]) -> int | None:
    return round(100 * sum(z[k] < 0 for k in ks) / len(ks)) if ks else None


def factor(key: str, c: dict[str, float], z: dict[str, float], cut: float | None = None) -> dict:
    """요인 c 가 컸던 달(cut 이 없으면 상위 20%, 있으면 그 아래)에 환율이 그해·그다음 해 내린 비율"""
    ks = sorted(k for k in c if k in z)
    up = cut is None
    if up:
        cut = sorted(c[k] for k in ks)[int(len(ks) * 0.8)]
    hit = [k for k in ks if (c[k] >= cut if up else c[k] <= cut)]
    nx = {k: z[add(k, 12)] for k in hit if add(k, 12) in z}
    m = max(c)
    return {"k": key, "m": m, "now": round(c[m], 1), "cut": round(cut, 1), "on": bool(c[m] >= cut if up else c[m] <= cut),
            "n": len(hit), "same": falls(z, hit), "next": falls(nx, list(nx))}


def why(z: dict[str, float], s: dict[str, dict[str, float]]) -> dict:
    """z = NZD/KRW 월평균의 1년 변화(%), s = 월 자료(kx·nx 수출, kr 외환보유액, ki·ni 3개월 금리)"""
    kx, nx = grow(avg3(s["kx"])), grow(avg3(s["nx"]))
    nxt = {k: z[add(k, 12)] for k in z if add(k, 12) in z}
    a, b = max(kx), max(nx)
    gap, res = less(kx, nx), grow(s["kr"])
    g = factor("gap", gap, z)
    al = [k for k in gap if k in res and k in z and kx[k] >= 10 and gap[k] >= g["cut"] and res[k] > 0]
    af = [k for k in al if k in nxt]
    mean = lambda d, ks: round(sum(d[k] for k in ks) / len(ks), 1) if ks else None  # noqa: E731
    return {"base": {"same": falls(z, list(z)), "next": falls(nxt, list(nxt))},
            "all": {"n": len(al), "same": falls(z, al), "next": falls(nxt, af), "avg": [mean(z, al), mean(nxt, af)]}, "kx": round(kx[a]), "nx": round(nx[b]),
            "list": [factor("exp", kx, z), g, factor("res", res, z),
                     factor("rate", grow(less(s["ni"], s["ki"]), True), z, -1.0)]}


def corr(a: list[float], b: list[float]) -> float:
    x = [math.log(a[i] / a[i - YEAR]) for i in range(YEAR, len(a))]
    y = [math.log(b[i] / b[i - YEAR]) for i in range(YEAR, len(b))]
    mx, my = sum(x) / len(x), sum(y) / len(y)
    return round(sum((p - mx) * (q - my) for p, q in zip(x, y)) / math.sqrt(sum((p - mx) ** 2 for p in x) * sum((q - my) ** 2 for q in y)), 2)


def build(krw: dict[str, float], nzd: dict[str, float], mon: dict[str, dict[str, float]], fx: dict, notes: dict) -> dict:
    """krw = 1달러의 원, nzd = 1 NZ달러의 달러. 미 연준 값이 며칠 늦어 끝은 앱의 ECB 값으로 잇는다"""
    s = fx.get("series") or {}
    end = min(max(krw), max(nzd))
    row = {d: (nzd[d], krw[d]) for d in krw if d in nzd and d >= START}
    for d, u, k in zip(s.get("d", []), s.get("USD", []), s.get("KRW", [])):
        if u and k and d > end:
            row[d] = (u, k / u)
    d = sorted(row)
    nu, uk = [row[k][0] for k in d], [row[k][1] for k in d]
    v = [a * b for a, b in zip(nu, uk)]
    now = {"d": d[-1], "nu": round(nu[-1], 4), "uk": round(uk[-1], 1), "v": round(v[-1], 1)}
    out = []
    for sc in notes["list"]:
        lo, hi = won(sc)
        x = near(lo, hi, v[-1])
        a, b = near(*sc["nu"], nu[-1]) / nu[-1] - 1, near(*sc["uk"], uk[-1]) / uk[-1] - 1
        inside = x == v[-1]
        out.append({"k": sc["k"], "lo": round(lo), "hi": round(hi), "near": round(x, 1), "in": inside,
                    "touch": None if inside else touch(v, x / v[-1] - 1),
                    "both": both(nu, uk, d, a, b) if a and b else None,
                    "last": None if inside else last_at(d, v, x, v[-1])})
    m = months(d, v)
    return {"asof": now, "from": d[0], "list": out, "corr": corr(nu, uk),
            "y1": {"nu": round(100 * (nu[-1] / nu[-1 - YEAR] - 1), 1), "uk": round(100 * (uk[-1] / uk[-1 - YEAR] - 1), 1)}, "why": why(grow(m), mon), "like": like(d, v),
            "line": {"ym0": min(m), "v": [round(m[k]) for k in sorted(m)]}}


def main() -> int:
    try:
        ids = {"KRW": "DEXKOUS", "NZD": "DEXUSNZ", "ni": "IR3TIB01NZM156N", "ki": "IR3TIB01KRM156N",
               "kx": "XTEXVA01KRM667S", "nx": "XTEXVA01NZM667S", "kr": "TRESEGKRM052N"}
        s = {k: parse_csv(get(FRED.format(i)).decode()) for k, i in ids.items()}
        if any(len(x) < 300 for x in s.values()):
            raise ValueError("받은 자료가 너무 짧다")
        mon = {k: {d[:7]: v for d, v in s[k].items()} for k in ids if k not in ("KRW", "NZD")}
        out = build(s["KRW"], s["NZD"], mon, json.loads(FX.read_text("utf-8")), json.loads(NOTES.read_text("utf-8")))
    except Exception as e:  # noqa: BLE001 — 하루 못 받아도 옛 값(날짜 표시)으로 버틴다
        print(f"::warning::scenario.json 을 갱신하지 못함: {type(e).__name__}: {e}")
        return 0
    out = {"generated_at": datetime.now(timezone.utc).isoformat(timespec="minutes"), **out}
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print([(x["k"], x["lo"], x["hi"], x["touch"], x["both"], x["last"]) for x in out["list"]], OUT.stat().st_size, "bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
