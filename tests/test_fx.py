import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import fx  # noqa: E402


def fake_rates(n=600, end_val=900.0):
    d0 = date(2025, 1, 1)
    out = {}
    for i in range(n):
        v = 780 + (end_val - 780) * i / (n - 1)
        out[(d0 + timedelta(days=i)).isoformat()] = {"KRW": v, "USD": 0.6, "AUD": 0.9}
    return out


def test_summary_and_signal():
    r = fake_rates()
    data = fx.build(r, None, {"alerts": {"nzd_krw_at_or_above": 880}}, None, datetime(2026, 8, 24, tzinfo=timezone.utc))
    k = data["pairs"]["KRW"]
    assert k["last"] == 900.0 and k["pct1y"] == 100.0 and k["hi52"] == 900.0
    assert data["signal"]["to_kr"] == "아주 유리" and data["signal"]["to_nz"] == "아주 불리"
    assert any("880" in a for a in data["new_alerts"]) and any("상위 10%" in a for a in data["new_alerts"])
    # 다음 날 같은 상태면 알림을 다시 보내지 않는다
    again = fx.build(r, data, {"alerts": {"nzd_krw_at_or_above": 880}}, None, datetime(2026, 8, 25, tzinfo=timezone.utc))
    assert again["new_alerts"] == []
    assert len(data["series"]["d"]) == len(data["series"]["KRW"])


# ── 방향 신호 ──
import math  # noqa: E402

import forecast as fc  # noqa: E402


def series(n=520, start=800.0, drift=0.0, wobble=0.0):
    d0 = date(2025, 1, 1)
    return [((d0 + timedelta(days=i)).isoformat(), start * (1 + drift) ** i * (1 + wobble * math.sin(i / 7))) for i in range(n)]


def test_forecast_uptrend_and_missing_factors():
    k = series(drift=0.0006)
    out = fc.build(k, {})
    s = out["horizons"]["mid"]
    assert s["label"] in ("상승 우세", "약한 상승") and s["score"] > 0  # 추세(+)가 1년 최고 위치(−)보다 무겁다
    mom = next(f for f in s["factors"] if f["id"] == "momentum")
    assert mom["score"] > 0 and "추세" in mom["why"]
    # 보조 데이터가 없으면 그 요인은 빠지고 missing 에 남는다
    assert {"usd", "risk", "rates"} <= set(s["missing"]) and next(f for f in s["factors"] if f["id"] == "usd")["score"] is None
    # 장기: 2년 최고 근처라 위치 요인은 되돌림(하락) 쪽
    pos = next(f for f in out["horizons"]["long"]["factors"] if f["id"] == "position")
    assert pos["score"] < 0
    w = series(wobble=0.01)
    b = fc.band(w, 63)
    assert b["lo90"] < b["lo68"] < w[-1][1] < b["hi68"] < b["hi90"]


def test_forecast_rates_and_linked_factor_sign_from_history():
    k = series(wobble=0.01)
    rates = {"NZ": [(f"2026-{m:02d}", 4.0 + 0.1 * m) for m in range(1, 10)], "KR": [(f"2026-{m:02d}", 3.0) for m in range(1, 10)]}
    r = fc.f_rates(rates)
    assert r["score"] == 2 and "뉴질랜드달러에 유리" in r["why"]
    assert fc.f_rates({"NZ": rates["NZ"]}) is None
    # NZD/KRW 와 반대로 움직이는 지표가 최근 올랐으면 하락 쪽 점수
    inv = [(d, 100 / v * 800 * (1 + 0.0005 * i)) for i, (d, v) in enumerate(k)]
    f = fc.f_linked(k, inv, "지표", 20, 2.0)
    assert f["corr"] < -0.15
    assert (f["score"] < 0) == (f["value"] > 0) or f["score"] == 0
    flat = [(d, 100.0 + (i % 3) * 0.01) for i, (d, _) in enumerate(k)]
    assert fc.f_linked(k, flat, "지표", 20, 2.0)["score"] == 0  # 관계가 약하면 중립


def test_forecast_log_scores_matured_signals():
    k = series(drift=0.0006)
    out = fc.build(k[:-70], {})
    log = out["log"]
    assert any(e["hz"] == "mid" and e["ok"] is None for e in log)
    out2 = fc.build(k, {}, log)
    live = out2["horizons"]["mid"]["live"]
    assert live["n"] == 1 and live["hit"] == 1  # 상승 신호 뒤 실제로 올랐음
    bt = out2["horizons"]["mid"]["backtest"]
    assert bt and bt["n"] >= 12 and bt["rate"] > 60


def test_build_includes_forecast_and_survives_bad_extra():
    r = fake_rates()
    data = fx.build(r, None, {}, None, datetime(2026, 8, 24, tzinfo=timezone.utc), {"usd": [("x", 1.0)], "rates": None})
    assert set(data["forecast"]["horizons"]) == {"short", "mid", "long"}


def test_forecast_hist_and_decomp():
    r = fake_rates()
    d1 = fx.build(r, None, {}, None, datetime(2026, 8, 24, tzinfo=timezone.utc), {})
    f = d1["forecast"]
    assert len(f["hist"]) == 1 and set(f["hist"][0]["h"]) == {"short", "mid", "long"}
    dc = f["decomp"]["1개월"]
    assert abs((1 + dc["nzdusd"] / 100) * (1 + dc["usdkrw"] / 100) - (1 + dc["nzdkrw"] / 100)) < 0.002
    d2 = fx.build(r, d1, {}, None, datetime(2026, 8, 25, tzinfo=timezone.utc), {})
    assert len(d2["forecast"]["hist"]) == 1  # 같은 기준일은 한 줄만


def test_policy_and_fed_factors_from_cb():
    k = series(wobble=0.01)
    asof = k[-1][0]
    a = date.fromisoformat(asof)
    d1, d2 = (a + timedelta(days=7)).isoformat(), (a + timedelta(days=40)).isoformat()
    cb = {"generated_at": asof, "banks": {
        "nz": {"rate": 2.75, "bias": "hike", "meetings": [{"date": d1, "exp": 0.25}]},
        "kr": {"rate": 3.25, "bias": "hold", "meetings": [{"date": d2}]},
        "us": {"rate": 3.875, "rate_label": "3.75–4.00%", "bias": "hike", "meetings": [{"date": d1, "exp": 0.25}], "dots": {"median": {}}}}}
    p = fc.f_policy(cb, asof, 63)
    assert p["score"] == 1 and "뉴질랜드달러에 유리" in p["why"]
    # 한국 회의만 기간 안에 있고 인상 쪽이면 원화 쪽
    cb2 = {**cb, "banks": {**cb["banks"], "nz": {"rate": 2.75, "bias": "hold", "meetings": []}, "kr": {"rate": 3.25, "bias": "hike", "meetings": [{"date": d1}]}}}
    assert fc.f_policy(cb2, asof, 63)["score"] < 0
    # 오래된 가이던스·없는 데이터는 빼고 계산
    old = fc.f_policy({**cb, "generated_at": "2020-01-01"}, asof, 63)
    assert old["score"] is None and "일 전 것" in old["why"] and fc.f_policy(None, asof, 63) is None
    # 결과를 모르는 회의가 있거나, 가이던스가 직전 결정보다 앞서면 빼고 까닭을 남긴다(한쪽만 알고 차이를 셈하지 않음)
    y, w = (a - timedelta(days=3)).isoformat(), (a - timedelta(days=30)).isoformat()
    nz = {"rate": 2.75, "bias": "hike", "last": {"date": w}, "guidance_at": w, "meetings": [{"date": y}, {"date": d1}]}
    gone = fc.f_policy({**cb, "banks": {**cb["banks"], "nz": nz}}, asof, 63)
    assert gone["score"] is None and "반영하지 못함" in gone["why"]
    late = fc.f_policy({**cb, "banks": {**cb["banks"], "nz": {**nz, "last": {"date": y}, "meetings": [{"date": d1}]}}}, asof, 63)
    assert late["score"] is None and "새" not in late["why"] and "가이던스를 아직 적지 못함" in late["why"]
    fs = fc.factors(k, {"cb": {**cb, "banks": {**cb["banks"], "nz": nz}}}, "mid")
    assert "policy" in fc.combine(fs, "mid")["missing"]
    # 연준: 달러와 같은 방향으로 움직이는 통화쌍이면 인상 예상 = 상승 쪽
    same = [(d, v * 0.1) for d, v in k]
    f = fc.f_fed(cb, k, same, asof, 63)
    assert f["corr"] > 0.15 and f["score"] > 0
    out = fc.build(k, {"cb": cb, "usd": same})
    ids = {x["id"] for x in out["horizons"]["mid"]["factors"]}
    assert {"policy", "fed"} <= ids


def test_downside_probabilities_and_calibration():
    import math
    import downside as ds
    # 금리 차가 오른 달에 환율도 오르는 가짜 과거 → β > 0
    months = [f"{2006 + i // 12}-{i % 12 + 1:02d}" for i in range(120)]
    ra = [(m, 3 + 0.1 * math.sin(i / 3)) for i, m in enumerate(months)]
    rb = [(m, 3.0) for m in months]
    fxm, v = [], 800.0
    for i, m in enumerate(months):
        if i:
            v *= math.exp((ra[i][1] - ra[i - 1][1]) * 0.03 + 0.002 * ((-1) ** i))
        fxm.append((m, v))
    c = ds.calibrate(fxm, ra, rb)
    assert c["beta"] > 0 and c["n"] == 119
    # 확률: 더 깊은 하락일수록 확률이 작고, '한 번이라도 닿을' 확률이 '기간 끝' 확률보다 크다
    t2, e2 = ds.probs(0.0, 0.05, 2)
    t8, e8 = ds.probs(0.0, 0.05, 8)
    assert t2 > t8 and t2 >= e2 and 0 < e8 < e2 < 0.5
    k = series(wobble=0.01)
    a = date.fromisoformat(k[-1][0])
    cb = {"generated_at": k[-1][0], "banks": {
        "nz": {"rate": 2.75, "bias": "hold", "meetings": [{"date": (a + timedelta(days=10)).isoformat()}]},
        "kr": {"rate": 3.25, "bias": "hold", "meetings": [{"date": (a + timedelta(days=40)).isoformat()}]},
        "us": {"rate": 3.875, "bias": "hold", "meetings": [{"date": (a + timedelta(days=10)).isoformat()}]}}}
    usd = [(d, v * 1.8) for d, v in k]
    out = ds.build({"NZD": k, "USD": usd}, {"NZD": {"beta": 4.0, "t": 3.0}, "USD": {"beta": 4.0, "t": 3.0}}, cb, k[-1][0])
    nz = out["pairs"]["NZD"]
    keys = [s["key"] for s in nz["scenarios"]]
    assert keys == ["base", "kr", "nz"] and [s["key"] for s in out["pairs"]["USD"]["scenarios"]] == ["base", "kr", "us"]
    base, kr = nz["scenarios"][0]["rows"], nz["scenarios"][1]["rows"]
    # 1개월 안에는 한은 회의가 없어 같고, 3개월에는 한은 인상 → 원화 강세 쪽 → 하락 확률이 더 큼
    assert kr[0]["touch"] == base[0]["touch"]
    assert kr[1]["touch"][1] >= base[1]["touch"][1] and kr[1]["center"] < base[1]["center"] and kr[1]["dd"] == base[1]["dd"] - 0.25
    assert len(nz["targets"]) == 4 and nz["targets"][0] > nz["targets"][-1]
    assert out["cb_used"] is True
    # 한 나라의 회의 결과를 모르면 금리 차 변화를 0 으로 두고 cb_used 를 내린다
    wait = {**cb, "banks": {**cb["banks"], "nz": {**cb["banks"]["nz"], "bias": "hike", "pending": {"date": k[-1][0]}}}}
    out2 = ds.build({"NZD": k, "USD": usd}, {"NZD": {"beta": 4.0, "t": 3.0}, "USD": None}, wait, k[-1][0])
    assert out2["cb_used"] is False and all(r["dd"] == 0 for r in out2["pairs"]["NZD"]["scenarios"][0]["rows"])


def test_updown_symmetric_without_drift():
    import downside as ds
    # 중심 이동이 없으면 오를 확률·내릴 확률이 거의 대칭(로그 기준이라 같은 % 면 위쪽이 살짝 더 가까움)
    d, u = ds.probs(0.0, 0.05, 4), ds.probs_up(0.0, 0.05, 4)
    assert abs(d[0] - u[0]) < 0.03 and u[0] > d[0]
    k = series(wobble=0.01)
    out = ds.build({"NZD": k}, {"NZD": None}, None, k[-1][0])
    r = out["pairs"]["NZD"]["scenarios"][0]["rows"][1]
    assert len(r["up_touch"]) == 4 and abs(r["p_up"] - 50) < 1 and out["pairs"]["NZD"]["targets_up"][0] > k[-1][1]


def test_history_lean_tilts_probability():
    import downside as ds
    # 1년 저점에서 늘 반등하는 가짜 과거 → 지금이 저점이면 '오를 확률'이 50% 보다 커야 함
    k = series(n=1800, wobble=0.03)
    t = ds.history_tables(k)
    assert set(t["cells"]) == {"21", "63", "126"}
    low = k[:-40] + [(d, v * 0.85) for d, v in k[-40:]]
    ln = ds.lean(low, t, 63)
    assert ln and 0 <= ln["p_up"] <= 100 and ln["a"]["n"] > 0
    out = ds.build({"NZD": low}, {"NZD": None, "tables": {"NZD": t}}, None, low[-1][0])
    r = out["pairs"]["NZD"]["scenarios"][0]["rows"][1]
    assert abs(r["p_up"] - ln["p_up"]) < 1.5   # 표의 '지금' 줄도 같은 기울기
