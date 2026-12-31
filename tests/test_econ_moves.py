import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import econ_moves as E  # noqa: E402

T0 = datetime(2026, 6, 1, tzinfo=timezone.utc)


def bars(n=1200, jump=600):
    # 평소에는 한 시간마다 ±0.1% 를 오가고(하루 뒤 제자리 근처), jump 번째 막대에서 2% 오름
    out = []
    for i in range(n):
        p = 800 * (1.001 if i % 7 < 3 else 1) * (1.02 if i >= jump else 1)
        out.append((int((T0 + timedelta(hours=i)).timestamp()), p))
    return out


def test_move_is_measured_from_the_bar_before_the_release():
    b = E._B(bars())
    t = int((T0 + timedelta(hours=600)).timestamp())
    assert 1.8 < E.move(b, t) < 2.2
    assert abs(E.move(b, t + 2 * 3600)) < 0.2        # 이미 오른 뒤의 발표
    assert E.move(b, b.ts[-1]) is None and E.move(b, b.ts[0] - 9 * 3600) is None


def test_build_counts_only_past_releases():
    now = T0 + timedelta(hours=1100)
    at = lambda h: (T0 + timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M:%SZ")  # noqa: E731
    econ = {"events": [{"id": "cpi", "items": [{"at": at(1190)}], "past": [at(600), at(300)]}, {"id": "new", "items": [{"at": at(1195)}]}]}
    d = E.build(econ, {"NZDKRW": bars()}, now)
    r = d["events"]["cpi"]["NZDKRW"]
    assert r["n"] == 2 and "new" not in d["events"] and r["last"]["c"] > 1.8 and r["med"] > r["typ"]
