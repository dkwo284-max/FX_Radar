"""원화·NZ달러·호주달러·달러 중 무엇으로 둘까: 둘씩 견준 게이지 6개와 종합 (AI 0회) → web/data/usd.json

둘씩(PAIRS): 이름은 '앞_뒤'(예: KRW_NZD). 점수는 −100(앞 통화 쪽) ~ +100(뒤 통화 쪽), 환율은 뒤 통화 1단위의 앞 통화 값.
요인과 무게는 WEIGHTS 하나뿐이고, 결과를 좋게 보이려고 맞춘 값이 아니다.
  price 50  뒤 통화의 값이 최근 5년·10년 평균보다 비싼가 (비싸면 −, 싸면 +)
  rate  30  두 나라의 3개월 금리 차이가 지난 10년 평균보다 넓은가 (넓으면 +)
  stress 10 미국 금융시장 긴장(시카고 연은 NFCI). 평소보다 긴장이면 +
  war   10  전쟁·지정학 위험 지수(Caldara·Iacoviello GPR, 30일 평균, 100 = 1985~2019년 평균). 높으면 +

달러가 끼지 않은 짝에는 stress·war 를 넣지 않는다(XW). 견줄 사건이 짝마다 7~8번뿐이다(events 참고).
종합(combine): 통화마다 나머지 셋과 견준 점수의 평균. 넷을 더하면 늘 0 이라, 똑같이 나눈 비중에서 점수/200 만큼 기울인 예시 비중의 합도 100%가 된다.

위기·전쟁의 무게가 작은 까닭: 금융위기 직후 석 달은 달러가 자주 올랐지만 1년 뒤에는 반반이었고, 전쟁은 석 달 뒤에도 반반이었다(events 참고).
과거 시험(study)은 그날 알 수 있던 값만 쓴다: 금리는 한두 달, NFCI·GPR 은 일주일 늦춰 읽는다. (NFCI 는 나중에 고쳐 발표되므로 완전히 그때 값은 아니다)
자료를 못 받으면 옛 파일을 그대로 두고 끝낸다.
"""
from __future__ import annotations

import bisect
import json
import math
import sys
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FX = ROOT / "web" / "data" / "fx.json"
OUT = ROOT / "web" / "data" / "usd.json"
UA = "FXRadarBot/1.0 (+https://github.com/dkwo284-max/FX_Radar)"
FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={}&cosd=1980-01-01"
GPR = "https://www.matteoiacoviello.com/gpr_files/data_gpr_daily_recent.xls"

WEIGHTS = {"price": 50, "rate": 30, "stress": 10, "war": 10}
XW = {**WEIGHTS, "stress": 0, "war": 0}
EDGE = 25            # ±25 를 넘어야 한쪽을 권한다
YEAR, QUARTER = 250, 63
CUR = ("KRW", "NZD", "AUD", "USD")
PAIRS = [(a, b) for i, a in enumerate(CUR) for b in CUR[i + 1:]]
# 변동환율이 된 때: 호주달러 1983-12-12, NZ달러 1985-03-04. 원화는 1990년부터(1997-12-16 전에는 폭을 묶어 둠)
START = {"KRW": "1990-01-01", "NZD": "1985-03-04", "AUD": "1983-12-12", "USD": "1980-01-01"}
DP = {"KRW": 1, "NZD": 3, "AUD": 3}      # 앞 통화로 적는 값의 자릿수

# 큰 사건: fin = 금융위기, war = 전쟁. 날짜는 사건이 난 날(시장은 그 전 거래일 값과 비교)
EVENTS = [
    ("1990-08-02", "이라크의 쿠웨이트 침공", "war"), ("1997-11-21", "한국 외환위기(IMF 요청)", "fin"),
    ("2001-09-11", "9·11 테러", "war"), ("2003-03-20", "이라크 전쟁", "war"), ("2007-08-09", "신용경색 시작", "fin"),
    ("2008-09-15", "리먼 파산", "fin"), ("2010-05-06", "유럽 재정위기", "fin"), ("2011-08-05", "미국 신용등급 강등", "fin"),
    ("2014-02-27", "러시아의 크림반도 점령", "war"), ("2020-02-21", "코로나 충격", "fin"), ("2022-02-24", "우크라이나 전쟁", "war"),
    ("2023-03-10", "SVB 파산", "fin"), ("2023-10-07", "이스라엘·하마스 전쟁", "war"), ("2025-06-13", "이스라엘·이란 충돌", "war"),
    ("2026-02-28", "미국·이스라엘의 이란 공격", "war"),
]


def clip(v: float, lo: float = -1.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, v))


def f_price(z: float) -> float:
    return clip(-z / 1.5)


def f_rate(gap: float) -> float:
    return clip(gap / 2)


def f_stress(nfci: float) -> float:
    return clip((nfci + 0.5) / 0.8, -0.5)


def f_war(gpr: float) -> float:
    return clip((gpr - 100) / 100, -0.5)


def total(p: dict[str, float], w: dict[str, int] = WEIGHTS) -> float:
    return sum(w[k] * p[k] for k in w)


def combine(sc: dict[str, float]) -> dict[str, float]:
    """{'KRW_NZD': 점수, …} → 통화별 종합 점수(나머지와 견준 점수의 평균)"""
    out = dict.fromkeys(CUR, 0.0)
    for k, v in sc.items():
        a, b = k.split("_")
        out[a] -= v / (len(CUR) - 1)
        out[b] += v / (len(CUR) - 1)
    return out


def top(c: dict[str, float]):
    """EDGE 를 넘는 1등이 있을 때만 그 통화, 아니면 None(나눠 두기)"""
    b = max(c, key=c.get)
    return b if c[b] >= EDGE else None


def tilt(c: dict[str, float]) -> dict[str, float]:
    w = {k: max(0.0, 1 / len(CUR) + v / 200) for k, v in c.items()}
    t = sum(w.values())
    return {k: v / t for k, v in w.items()}


def zone(s: float) -> int:
    return 1 if s >= EDGE else -1 if s <= -EDGE else 0


# ── 받아오기 ──
def get(url: str, timeout: int = 60) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=timeout) as r:  # noqa: S310
        return r.read()


def parse_csv(text: str) -> dict[str, float]:
    out = {}
    for line in text.splitlines()[1:]:
        d, _, v = line.partition(",")
        if v.strip() not in ("", "."):
            out[d] = float(v)
    return out


def parse_gpr(raw: bytes) -> dict[str, float]:
    import xlrd  # 이 파일만 옛 엑셀 형식이다
    s = xlrd.open_workbook(file_contents=raw).sheet_by_index(0)
    head = [c.value for c in s.row(0)]
    a, b = head.index("DAY"), head.index("GPRD")
    out = {}
    for i in range(1, s.nrows):
        d, v = str(s.cell_value(i, a)).split(".")[0], s.cell_value(i, b)
        if len(d) == 8 and isinstance(v, float):
            out[f"{d[:4]}-{d[4:6]}-{d[6:]}"] = v
    return out


def add_ecb(usd: dict[str, dict], fx: dict) -> None:
    """usd[통화] = {날짜: 1달러의 값}. FRED(미 연준 H.10)는 며칠 늦어, 그 뒤 날짜는 이 앱의 ECB 환율로 잇는다."""
    s = fx.get("series") or {}
    last = {c: max(v) for c, v in usd.items()}
    for i, (d, u) in enumerate(zip(s.get("d", []), s.get("USD", []))):
        for c in usd:
            per_nzd = 1 if c == "NZD" else (s.get(c) or [None] * (i + 1))[i]
            if u and per_nzd and d > last[c]:
                usd[c][d] = per_nzd / u


# ── 계산 ──
class Asof:
    """그 날짜에 알 수 있던 마지막 값"""
    def __init__(self, src: dict[str, float]):
        self.k = sorted(src)
        self.v = [src[k] for k in self.k]
        self.c = [0.0]
        for x in self.v:
            self.c.append(self.c[-1] + x)

    def at(self, d: str):
        j = bisect.bisect_right(self.k, d)
        return self.v[j - 1] if j else None

    def mean(self, d: str, n: int):
        j = bisect.bisect_right(self.k, d)
        return (self.c[j] - self.c[j - n]) / n if j >= n else None


def back(d: str, n: int) -> str:
    return (date.fromisoformat(d) - timedelta(n)).isoformat()


def month(d: str, lag: int) -> str:
    n = int(d[:4]) * 12 + int(d[5:7]) - 1 - lag
    return f"{n // 12}-{n % 12 + 1:02d}-01"


class Pair:
    def __init__(self, code: str, fx: dict[str, float], us: Asof, loc: Asof, nfci: Asof, gpr: Asof):
        # us = 뒤 통화(값이 오르내리는 쪽)의 금리, loc = 앞 통화의 금리
        self.code, self.us, self.loc, self.nfci, self.gpr = code, us, loc, nfci, gpr
        self.w = WEIGHTS if code.endswith("USD") else XW
        self.memo = {}
        self.d = sorted(k for k in fx if k >= max(START[c] for c in code.split("_")))
        self.a = [fx[k] for k in self.d]
        self.lo = [math.log(x) for x in self.a]
        self.c, self.q = [0.0], [0.0]
        for x in self.lo:
            self.c.append(self.c[-1] + x)
            self.q.append(self.q[-1] + x * x)

    def z(self, i: int, n: int):
        k = max(0, i - n + 1)
        m = i - k + 1
        if m < 750:
            return None
        mu = (self.c[i + 1] - self.c[k]) / m
        sd = math.sqrt(max(1e-12, (self.q[i + 1] - self.q[k]) / m - mu * mu))
        return (self.lo[i] - mu) / sd

    def avg(self, i: int, n: int) -> float:
        k = max(0, i - n + 1)
        return math.exp((self.c[i + 1] - self.c[k]) / (i - k + 1))

    def flip(self, i: int, rest: float) -> dict:
        """다른 요인이 그대로일 때 어느 달러값에서 칸이 바뀌나: hi = 이 값 아래면 뒤 통화 쪽, lo = 이 값 위면 앞 통화 쪽"""
        ms = []
        for n in (5 * YEAR, 10 * YEAR):
            k = max(0, i - n + 1)
            m = i - k + 1
            mu = (self.c[i + 1] - self.c[k]) / m
            ms.append((mu, math.sqrt(max(1e-12, (self.q[i + 1] - self.q[k]) / m - mu * mu))))
        out = {}
        for key, s in (("hi", EDGE), ("lo", -EDGE)):
            f = (s - rest) / self.w["price"]
            x = (-3 * f + sum(mu / sd for mu, sd in ms)) / sum(1 / sd for _, sd in ms)
            out[key] = round(math.exp(x), max(0, DP[self.code[:3]] - 1)) if abs(f) < 1 else None
        return out

    def gap(self, m: str):
        u, v = self.us.at(m), self.loc.at(m)
        return None if u is None or v is None or m < max(self.us.k[0], self.loc.k[0]) else u - v

    def parts(self, i: int):
        if i not in self.memo:
            self.memo[i] = self._parts(i)
        return self.memo[i]

    def _parts(self, i: int):
        d = self.d[i]
        z5, z10 = self.z(i, 5 * YEAR), self.z(i, 10 * YEAR)
        lag = 1 if int(d[8:]) >= 20 else 2
        g = self.gap(month(d, lag))
        past = [x for x in (self.gap(month(d, lag + k)) for k in range(120)) if x is not None]
        nf, gp = self.nfci.at(back(d, 7)), self.gpr.mean(back(d, 7), 30)
        if None in (z5, z10, g, nf, gp) or len(past) < 36:
            return None
        z, avg = (z5 + z10) / 2, sum(past) / len(past)
        p = {"price": f_price(z), "rate": f_rate(g - avg), "stress": f_stress(nf), "war": f_war(gp)}
        return p, {"z": z, "gap": g, "gap_avg": avg, "nfci": nf, "gpr": gp}

    def ahead(self, i: int, h: int) -> float:
        """뒤 통화로 뒀을 때 앞 통화로 둔 것보다 h 거래일 뒤 얼마나 나았나(%): 환율 + 3개월 금리 차이"""
        gs = [g for g in (self.gap(month(self.d[j], 0)) for j in range(i, i + h, 21)) if g is not None]
        return math.log(self.a[i + h] / self.a[i]) * 100 + (sum(gs) / len(gs) if gs else 0) * h / YEAR


def summary(v: list[float]) -> dict | None:
    return {"avg": round(sum(v) / len(v), 1), "win": round(100 * sum(x > 0 for x in v) / len(v))} if v else None


def study(p: Pair, rows: list) -> dict:
    out = {}
    for name, lo, hi in (("all", "0", "9"), ("a", "0", "2005"), ("b", "2005", "2015"), ("c", "2015", "9")):
        z = {1: [], 0: [], -1: []}
        spells, last = {1: 0, 0: 0, -1: 0}, {}
        for i, s in rows:
            d = p.d[i]
            if not lo <= d < hi or i + YEAR >= len(p.d):
                continue
            k = zone(s)
            if k not in last or i - last[k] > 125:   # 반년 넘게 떨어져야 다른 때로 센다
                spells[k] += 1
            last[k] = i
            z[k].append(p.ahead(i, YEAR))
        n = sum(map(len, z.values()))
        out[name] = {"n": n, **{key: ({**summary(z[k]), "share": round(100 * len(z[k]) / n), "spells": spells[k]} if z[k] else None)
                                for key, k in (("hi", 1), ("mid", 0), ("lo", -1))}}
    return out


def events(pairs: dict[str, Pair]) -> list[dict]:
    out = []
    for d, name, kind in EVENTS:
        row = {"d": d, "name": name, "kind": kind}
        for c, p in pairs.items():
            i = bisect.bisect_left(p.d, d) - 1
            if i < 0:
                continue
            row[c] = [round((p.a[i + h] / p.a[i] - 1) * 100, 1) if i + h < len(p.a) else None for h in (21, QUARTER, 125, YEAR)]
        # 1997-12-16 전의 원화는 정부가 폭을 묶어 둔 환율이라 1990년 사건은 원화 집계에서 뺀다
        if d < "1997":
            row = {k: v for k, v in row.items() if not k.startswith("KRW")}
        out.append(row)
    return out


def ev_stats(ev: list[dict], code: str) -> dict:
    out = {}
    for kind in ("fin", "war"):
        r = {}
        for key, k in (("m3", 1), ("y1", 3)):
            v = [e[code][k] for e in ev if e["kind"] == kind and code in e and e[code][k] is not None]
            r[key] = {"n": len(v), "up": sum(x > 0 for x in v), "avg": round(sum(v) / len(v), 1), "lo": min(v), "hi": max(v)}
        out[kind] = r
    return out


def overall(pairs: dict[str, Pair]) -> dict:
    base = pairs["KRW_USD"]

    def at(d: str):
        j = {k: bisect.bisect_right(p.d, d) - 1 for k, p in pairs.items()}
        x = {k: pairs[k].parts(i) if i >= 0 else None for k, i in j.items()}
        return (j, combine({k: total(x[k][0], pairs[k].w) for k in x})) if all(x.values()) else None

    out = {}
    got = [(base.d[i], at(base.d[i])) for i in range(0, len(base.d), 5)]
    got = [(d, *g) for d, g in got if g]
    for name, lo, hi in (("all", "0", "9"), ("a", "0", "2005"), ("b", "2005", "2015"), ("c", "2015", "9")):
        z, spells, last, tl = {}, {}, {}, []
        for n, (d, j, c) in enumerate(got):
            if not lo <= d < hi or any(j[f"{c}_USD"] + YEAR >= len(pairs[f"{c}_USD"].d) for c in CUR[:-1]):
                continue
            r = {"USD": 0.0, **{c: -pairs[f"{c}_USD"].ahead(j[f"{c}_USD"], YEAR) for c in CUR[:-1]}}   # 달러에 견준 1년 성적
            eq, t = sum(r.values()) / len(r), top(c) or "MIX"
            w = tilt(c)
            tl.append(sum(w[k] * r[k] for k in r) - eq)
            if n - last.get(t, -99) > 25:
                spells[t] = spells.get(t, 0) + 1
            last[t] = n
            z.setdefault(t, []).append(((r[t] - eq) if t != "MIX" else 0.0, max(r, key=r.get) == t))
        n = sum(map(len, z.values()))
        out[name] = {"n": n, "tilt": summary(tl), **{t: {**summary([g for g, _ in v]), "first": round(100 * sum(f for _, f in v) / len(v)),
                     "share": round(100 * len(v) / n), "spells": spells[t]} for t, v in z.items()}}
    # 시기 띠: 수요일마다 1등 통화 한 글자(U·K·N·A, 나눠 두기는 -)
    w = date.fromisoformat(got[0][0])
    w += timedelta((2 - w.weekday()) % 7)
    w0, wk = w, ""
    while w <= date.fromisoformat(base.d[-1]):
        g = at(w.isoformat())
        t = top(g[1]) if g else None
        wk += t[0] if t else "-"
        w += timedelta(7)
    c = at(base.d[-1])[1]
    return {"score": {k: round(v) for k, v in c.items()}, "top": top(c), "study": out, "wk": {"d0": w0.isoformat(), "t": wk}}


def build(usd: dict[str, dict], rates: dict[str, dict], nfci: dict, gpr: dict) -> dict:
    A = {k: Asof(v) for k, v in {**rates, "nfci": nfci, "gpr": gpr}.items()}
    pairs = {}
    for a, b in PAIRS:
        fx = usd[a] if b == "USD" else {d: v / usd[b][d] for d, v in usd[a].items() if d in usd[b]}
        pairs[f"{a}_{b}"] = Pair(f"{a}_{b}", fx, A[b], A[a], A["nfci"], A["gpr"])
    ev, out = events(pairs), {}
    for c, p in pairs.items():
        i, dp = len(p.d) - 1, DP[c[:3]]
        got = p.parts(i)
        if not got:
            raise ValueError(f"{c}: 요인이 비었다")
        prt, raw = got
        rows = [(j, total(x[0], p.w)) for j in range(0, len(p.d), 5) for x in [p.parts(j)] if x]
        # 그래프: 수요일마다 한 점(그날까지의 마지막 값)
        w = date.fromisoformat(p.d[rows[0][0]])
        w += timedelta((2 - w.weekday()) % 7)
        w0, r, s, end = w, [], [], date.fromisoformat(p.d[-1])
        while w <= end:
            j = bisect.bisect_right(p.d, w.isoformat()) - 1
            x = p.parts(j)
            r.append(round(p.a[j], dp))
            s.append(round(total(x[0], p.w)) if x else None)
            w += timedelta(7)
        out[c] = {
            "last": round(p.a[i], dp + 1), "date": p.d[i], "score": round(total(prt, p.w)),
            "avg5": round(p.avg(i, 5 * YEAR), dp), "avg10": round(p.avg(i, 10 * YEAR), dp),
            "parts": {k: round(p.w[k] * prt[k], 1) for k in p.w if p.w[k]}, "raw": {k: round(v, 2) for k, v in raw.items()},
            "flip": p.flip(i, total({**prt, "price": 0}, p.w)),
            "study": study(p, rows), "ev": ev_stats(ev, c), "wk": {"d0": w0.isoformat(), "r": r, "s": s},
        }
    return {"weights": WEIGHTS, "edge": EDGE, "pairs": out, "all": overall(pairs), "events": ev,
            "asof": {"rate": min(A[c].k[-1] for c in CUR)[:7], "nfci": A["nfci"].k[-1], "gpr": A["gpr"].k[-1]}}


def main() -> int:
    try:
        ids = {"KRW": "DEXKOUS", "NZD": "DEXUSNZ", "AUD": "DEXUSAL", "nfci": "NFCI", **{f"r{c}": f"IR3TIB01{n}M156N" for c, n in zip(CUR, ("KR", "NZ", "AU", "US"))}}
        s = {k: parse_csv(get(FRED.format(v)).decode()) for k, v in ids.items()}
        gpr = parse_gpr(get(GPR, 120))
        if any(len(v) < 300 for v in s.values()) or len(gpr) < 9000:
            raise ValueError("받은 자료가 너무 짧다")
        # 연준은 NZ달러·호주달러를 '1단위의 달러 값'으로 적어 뒤집는다
        usd = {"KRW": s["KRW"], **{c: {d: 1 / v for d, v in s[c].items()} for c in ("NZD", "AUD")}}
        add_ecb(usd, json.loads(FX.read_text("utf-8")))
        out = build(usd, {c: s[f"r{c}"] for c in CUR}, s["nfci"], gpr)
    except Exception as e:  # noqa: BLE001 — 하루 못 받아도 옛 값(날짜 표시)으로 버틴다
        print(f"::warning::usd.json 을 갱신하지 못함: {type(e).__name__}: {e}")
        return 0
    out = {"generated_at": datetime.now(timezone.utc).isoformat(timespec="minutes"), **out}
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print({c: p["score"] for c, p in out["pairs"].items()}, out["all"]["score"], OUT.stat().st_size, "bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
