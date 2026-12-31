import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import econ_dates as E  # noqa: E402

NOW = datetime(2027, 2, 3, 0, 0, tzinfo=timezone.utc)


def test_next_date_is_1045_auckland():
    assert E.next_date('{&quot;NextUpdatedDate&quot;:&quot;3 February 2027&quot;}') == "2027-02-02T21:45Z"   # 여름 시간
    assert E.next_date('"NextUpdatedDate":"21 July 2027"') == "2027-07-20T22:45Z"
    assert E.next_date("<html></html>") is None and E.next_date('"NextUpdatedDate":"31 February 2027"') is None


def test_roll_moves_past_and_counts_quarter():
    e = {"id": "nz-jobs", "items": [{"at": "2027-02-02T21:45Z", "ref": "4분기", "ref_en": "Q4"}], "past": ["2026-11-03T21:45Z"]}
    assert E.roll(e, "2027-05-04T22:45Z", NOW)
    assert e["items"] == [{"at": "2027-05-04T22:45Z", "ref": "1분기", "ref_en": "Q1"}] and e["past"][-1] == "2027-02-02T21:45Z"
    assert not E.roll(e, "2027-05-04T22:45Z", NOW)
    assert E.roll(e, "2027-05-05T22:45Z", NOW) and e["items"][0]["ref"] == "1분기"   # 날짜만 바뀜


def test_file_is_well_formed():
    raw = (ROOT / "web/notes/econ.json").read_text(encoding="utf-8")
    d = json.loads(raw)
    assert E.dump(d) == raw and d["checked"] and all(s["url"].startswith("https://") for s in d["sources"])
    assert len({e["id"] for e in d["events"]}) == len(d["events"])
    for e in d["events"]:
        at = [x["at"] for x in e["items"]]
        assert e["c"] in ("us", "kr", "nz", "au") and e["ko"] and e["en"] and at == sorted(at) and e["past"] == sorted(e["past"])
        for a in at + e["past"]:
            assert datetime.strptime(a, "%Y-%m-%dT%H:%MZ").weekday() < 6
