"""경제 발표 뒤 하루 동안 환율이 평소보다 얼마나 움직였는지 → web/data/econ-moves.json (매일, AI 0회)

발표 시각은 web/notes/econ.json 의 items·past(공식 일정). 값은 야후의 한 시간 간격 환율(최근 2년).
발표 직전 값과 24시간 뒤 값의 차이(방향 무시)를 모아 가운데값을 내고, 같은 기간 아무 평일 24시간의 가운데값과 견준다.
"""
from __future__ import annotations

import bisect
import json
import statistics
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAIRS = {"NZDKRW": "NZDKRW=X"}
H = 3600


def parse(d: dict) -> list[tuple[int, float]]:
    r = d["chart"]["result"][0]
    q = r["indicators"]["quote"][0]["close"]
    return [(t, float(p)) for t, p in zip(r["timestamp"], q) if p]


def fetch(sym: str) -> list[tuple[int, float]]:
    u = f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}?range=730d&interval=60m"
    with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"}), timeout=40) as r:
        return parse(json.load(r))


def move(bars: list[tuple[int, float]], t: int) -> float | None:
    """t 에 난 발표: 직전 막대의 끝값 → 24시간 뒤 (주말이 끼면 다음 장이 열린 뒤의 24시간째 막대). %"""
    ts = [b[0] for b in bars] if not isinstance(bars, _B) else bars.ts
    i = bisect.bisect_right(ts, t - H) - 1          # 시작이 t−1시간 이전인 막대 = t 까지 끝난 막대
    if i < 0 or t - ts[i] > 6 * H:
        return None
    j = i + 24
    if j >= len(ts) or ts[j] - ts[i] > 80 * H:
        return None
    return (bars[j][1] / bars[i][1] - 1) * 100


class _B(list):
    def __init__(self, x):
        super().__init__(x)
        self.ts = [b[0] for b in x]


def build(econ: dict, bars: dict[str, list], now: datetime) -> dict:
    out: dict = {"generated_at": now.isoformat(timespec="seconds"), "events": {}}
    B = {k: _B(v) for k, v in bars.items()}
    typ = {}
    for k, b in B.items():
        v = [abs(m) for m in (move(b, t + H) for t in b.ts[::5]) if m is not None]
        typ[k] = statistics.median(v) if len(v) > 100 else None
    for e in econ.get("events", []):
        when = sorted({x["at"] if isinstance(x, dict) else x for x in [*e.get("items", []), *e.get("past", [])]})
        ts = [datetime.fromisoformat(w.replace("Z", "+00:00")) for w in when]
        row = {}
        for k, b in B.items():
            if not typ[k]:
                continue
            got = [(t, m) for t in ts if t < now and (m := move(b, int(t.timestamp()))) is not None]
            if got:
                row[k] = {"n": len(got), "med": round(statistics.median(abs(m) for _, m in got), 3), "typ": round(typ[k], 3),
                          "last": {"d": got[-1][0].date().isoformat(), "c": round(got[-1][1], 2)}}
        if row:
            out["events"][e["id"]] = row
    return out


def main() -> int:
    econ = json.loads((ROOT / "web/notes/econ.json").read_text(encoding="utf-8"))
    d = build(econ, {k: fetch(s) for k, s in PAIRS.items()}, datetime.now(timezone.utc))
    if not d["events"]:
        print("no past release could be measured; keep the old file")
        return 0
    (ROOT / "web/data/econ-moves.json").write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print({k: (v.get("NZDKRW") or {}).get("n") for k, v in d["events"].items()})
    return 0


if __name__ == "__main__":
    sys.exit(main())
