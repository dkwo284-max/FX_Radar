import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import scenario as S  # noqa: E402


def days(n, y0=1999):
    from datetime import date, timedelta
    return [(date(y0, 1, 1) + timedelta(i)).isoformat() for i in range(n)]


def test_near_and_won():
    assert S.won({"nu": [0.5, 0.6], "uk": [1200, 1300]}) == (600, 780)
    assert S.near(600, 650, 700) == 650 and S.near(750, 780, 700) == 750 and S.near(690, 710, 700) == 700


def test_touch_counts_days_that_reach_the_move_within_a_year():
    v = [100.0] * 300 + [90.0] * 300          # 300번째 날에 10% 내림
    n = len(v) - S.YEAR
    assert S.touch(v, -0.099) == round(100 * 250 / n, 1)
    assert S.touch(v, -0.11) == 0 and S.touch(v, 0.01) == 0


def test_both_needs_the_two_moves_together():
    n = 600
    nu, uk, d = [0.6] * 300 + [0.54] * 300, [1300.0] * 600, days(n)
    assert S.both(nu, uk, d, -0.05, -0.05)["p"] == 0
    r = S.both(nu, [1300.0] * 300 + [1200.0] * 300, d, -0.05, -0.05)
    assert r["p"] == round(100 * 250 / 350, 1) and r["yr"] == [1999, 2000]


def test_last_at_looks_the_right_way():
    d, v = days(5), [600, 700, 800, 750, 720]
    assert S.last_at(d, v, 700, 720) == d[1] and S.last_at(d, v, 750, 720) == d[3] and S.last_at(d, v, 500, 720) is None


def test_like_takes_the_first_day_of_each_fall():
    v = [1000.0] * 300 + [1000 - i for i in range(1, 201)] + [800.0] * 400
    r = S.like(days(len(v)), v)
    assert len(r) == 1 and abs(r[0]["v"] - 900) < 1.5 and r[0]["min"] == round(100 * (800 / r[0]["v"] - 1), 1) and r[0]["y1"] == r[0]["min"]


def test_factor_counts_this_year_and_next():
    ks = [S.add("2000-01", i) for i in range(60)]
    c = {k: (30.0 if 12 <= i < 24 else 1.0) for i, k in enumerate(ks)}      # 1년만 컸다
    z = {k: (-5.0 if 12 <= i < 24 else 5.0) for i, k in enumerate(ks)}      # 그해만 내렸다
    r = S.factor("exp", c, z)
    assert r["cut"] == 30 and r["n"] == 12 and r["same"] == 100 and r["next"] == 0 and r["on"] is False and r["now"] == 1
    r = S.factor("rate", {k: -v for k, v in c.items()}, z, -20.0)
    assert r["n"] == 12 and r["same"] == 100 and r["on"] is False


def test_months_growth_and_average():
    assert S.add("2026-11", 3) == "2027-02" and S.add("2026-01", -1) == "2025-12"
    s = {S.add("2020-01", i): 100.0 + i for i in range(14)}
    assert round(S.grow(s)["2021-01"], 1) == 12.0 and S.grow(s, True)["2021-02"] == 12 and S.avg3(s)["2020-03"] == 101


def test_saved_file_matches_notes():
    out, notes = json.loads(S.OUT.read_text("utf-8")), json.loads(S.NOTES.read_text("utf-8"))
    assert [x["k"] for x in out["list"]] == [x["k"] for x in notes["list"]]
    assert len(out["line"]["v"]) > 300 and out["from"].startswith("1999") and out["corr"] < 0
    w = out["why"]
    assert [x["k"] for x in w["list"]] == ["exp", "gap", "res", "rate"] and all(0 <= x["same"] <= 100 and 0 <= x["next"] <= 100 for x in w["list"])
    assert w["all"]["n"] > 12 and w["base"]["next"] > 0
