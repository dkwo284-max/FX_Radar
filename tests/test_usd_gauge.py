"""달러 게이지: 요인 방향 · 칸 나누기 · 미래 값을 미리 쓰지 않는지 · 칸이 바뀌는 달러값"""
import math
import sys
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import usd_gauge as g  # noqa: E402


def data(n=12 * 366, bump=None):
    d0, fx, gpr, nf = date(1990, 1, 1), {}, {}, {}
    for i in range(n):
        d = d0 + timedelta(i)
        k = d.isoformat()
        gpr[k] = 100.0
        if d.weekday() < 5:
            fx[k] = 1000 * math.exp(0.08 * math.sin(i / 200)) * (bump(k) if bump else 1)
        if d.weekday() == 4:
            nf[k] = -0.5
    m = {f"{y}-{x:02d}-01": 4.0 for y in range(1990, 2003) for x in range(1, 13)}
    return fx, gpr, nf, m


def pair(**kw):
    fx, gpr, nf, m = data(**kw)
    return g.Pair("KRW_USD", fx, g.Asof(m), g.Asof({k: 3.0 for k in m}), g.Asof(nf), g.Asof(gpr))


def test_direction_of_each_factor():
    assert g.f_price(1.5) == -1 and g.f_price(-3) == 1 and g.f_price(0) == 0
    assert g.f_rate(1) == 0.5 and g.f_rate(-9) == -1
    assert g.f_stress(-0.5) == 0 and g.f_stress(1) == 1 and g.f_stress(-5) == -0.5
    assert g.f_war(300) == 1 and g.f_war(100) == 0 and g.f_war(0) == -0.5
    assert sum(g.WEIGHTS.values()) == 100


def test_zone_edges():
    assert [g.zone(x) for x in (25, 24.9, 0, -24.9, -25)] == [1, 0, 0, 0, -1]


def test_no_look_ahead():
    a = pair()
    cut = a.d[2500]
    b = pair(bump=lambda k: 3 if k > cut else 1)
    assert a.parts(2500) == b.parts(2500)


def test_neutral_when_nothing_differs():
    p, raw = pair().parts(2500)
    assert raw["gap"] == 1 and p["rate"] == 0 and p["stress"] == 0 and p["war"] == 0


def test_flip_price_lands_on_the_edge():
    p = pair()
    f = p.flip(2500, 0)
    ln = lambda n: (sum(p.lo[max(0, 2501 - n):2501]) / min(n, 2501))  # noqa: E731
    sd = lambda n: math.sqrt(sum((x - ln(n)) ** 2 for x in p.lo[max(0, 2501 - n):2501]) / min(n, 2501))  # noqa: E731
    z = sum((math.log(f["hi"]) - ln(n)) / sd(n) for n in (1250, 2500)) / 2
    assert abs(50 * g.f_price(z) - 25) < 0.5
    assert f["hi"] < f["lo"]


def test_ahead_adds_interest():
    p = pair()
    want = math.log(p.a[1250] / p.a[1000]) * 100 + 1.0
    assert abs(p.ahead(1000, 250) - want) < 1e-9


def test_csv_and_ecb_join():
    assert g.parse_csv("d,v\n2026-01-01,.\n2026-01-02,1400\n") == {"2026-01-02": 1400.0}
    u = {"KRW": {"2026-01-02": 1400.0}, "NZD": {"2026-01-02": 1.8}, "AUD": {"2026-01-02": 1.5}}
    g.add_ecb(u, {"series": {"d": ["2026-01-02", "2026-01-05"], "KRW": [1, 720], "USD": [1, 0.5], "AUD": [1, 0.8]}})
    assert u["KRW"] == {"2026-01-02": 1400.0, "2026-01-05": 1440.0} and u["NZD"]["2026-01-05"] == 2 and u["AUD"]["2026-01-05"] == 1.6


def test_combine_is_balanced():
    assert len(g.PAIRS) == 6
    c = g.combine({"KRW_NZD": 30, "KRW_AUD": 0, "KRW_USD": 6, "NZD_AUD": -30, "NZD_USD": -30, "AUD_USD": 0})
    assert c["NZD"] == 30 and c["KRW"] == -12 and abs(sum(c.values())) < 1e-9
    assert g.top(c) == "NZD" and g.top(g.combine({"KRW_USD": 10})) is None
    t = g.tilt(c)
    assert abs(sum(t.values()) - 1) < 1e-9 and t["NZD"] == max(t.values())


def test_pairs_without_usd_ignore_stress_and_war():
    assert pair().w is g.WEIGHTS
    assert g.total({"price": 1, "rate": 1, "stress": 1, "war": 1}, g.XW) == 80
