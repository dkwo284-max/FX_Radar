"""기준금리 자동 확인: 제목 읽기 · 집계 · 공식 통계 반영 · 노트와 합치기."""
import pytest
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import cb_rates as cb  # noqa: E402

UTC = timezone.utc
NOTES = {"generated_at": "2026-10-28T10:00:00+13:00", "banks": {
    "nz": {"name": "RBNZ", "rate": 2.75, "rate_label": "OCR 2.75%", "last": {"date": "2026-10-28", "change": 0, "text": "2.75% 동결(4대2)"}, "bias": "hike", "guidance_at": "2026-10-28",
           "meetings": [{"date": "2026-12-09", "exp": 0.25}, {"date": "2027-02-10"}, {"date": "2027-03-17"}]},
    "us": {"name": "Fed", "rate": 3.875, "rate_label": "3.75–4.00%", "last": {"date": "2026-10-28", "change": 0, "text": "동결"}, "bias": "hike", "guidance_at": "2026-10-28",
           "meetings": [{"date": "2026-12-09"}, {"date": "2027-01-27"}]}}}


def art(title, outlet, at):
    return {"title": title, "outlet": outlet, "at": at, "link": ""}


def test_english_headlines():
    ok = [("nz", "RBNZ hikes OCR to 3%, signals more to come", 2.75, 3.0),
          ("nz", "Reserve Bank raises OCR by 25 basis points to 3.00%", 2.75, 3.0),
          ("nz", "RBNZ holds OCR at 2.75% in surprise split vote", 2.75, 2.75),
          ("nz", "Reserve Bank lifts official cash rate to 3 per cent", 2.75, 3.0),
          ("us", "Fed raises interest rates by quarter point to 4%-4.25% range", 3.875, 4.125),
          ("us", "Fed holds rates steady at 3.75%-4%", 3.875, 3.875)]
    for b, t, cur, want in ok:
        assert cb.read_en(t, b, cur) == want, t
    # 전망·질문·다른 은행·시중은행 금리·숫자 없는 제목은 세지 않는다
    for b, t in [("nz", "RBNZ expected to hike OCR to 3%"), ("nz", "Will the RBNZ hike the OCR to 3%?"), ("nz", "RBNZ to hold OCR at 2.75%, economists say"),
                 ("nz", "ANZ raises mortgage rates to 6.5% after OCR hike"), ("nz", "RBA hikes cash rate to 4.1% as RBNZ watches"), ("nz", "RBNZ hikes the OCR"),
                 ("nz", "RBNZ hikes OCR by 50 basis points to 3%"), ("nz", "RBNZ raises OCR to 5.5%")]:
        assert cb.read_en(t, b, 2.75) is None, t
    assert cb.read_en("Fed likely to raise rates next week", "us", 3.875) is None


def test_korean_headlines():
    for t, want in [("한은, 기준금리 연 3.25%로 0.25%p 인상", 3.25), ("한은 기준금리 동결…연 3.00% 유지", 3.0), ("[속보] 한은, 기준금리 3.00→3.25% 인상", 3.25), ("금통위, 기준금리 0.25%포인트 인상", 3.25)]:
        assert cb.read_ko(t, 3.0) == want, t
    for t in ["한은 기준금리 인상 전망 우세", "미 연준 기준금리 인상에 한은 고심", "한은, 기준금리 두 달 만에 또 인상", "한은 금리 인상이냐 동결이냐", "한은, 기준금리 3.25%로 0.5%p 인상"]:
        assert cb.read_ko(t, 3.0) is None, t


def test_tally_needs_three_outlets_after_the_decision():
    t0 = cb.decided_at("nz", "2026-12-09")
    late, early = t0 + timedelta(hours=1), t0 - timedelta(hours=5)
    up = "RBNZ hikes OCR to 3%"
    two = [art(up, "A", late), art(up, "B", late), art(up, "A", late + timedelta(hours=1))]      # 같은 언론사는 한 표
    assert cb.tally(two, "nz", 2.75, t0)["value"] is None
    three = two + [art("Reserve Bank lifts OCR to 3 per cent", "C", late)]
    r = cb.tally(three, "nz", 2.75, t0)
    assert r["value"] == 3.0 and set(r["outlets"]) == {"A", "B", "C"}
    assert cb.tally([{**x, "at": early} for x in three], "nz", 2.75, t0)["value"] is None         # 발표 전 기사는 세지 않음
    mixed = three + [art("RBNZ holds OCR at 2.75%", "D", late)]
    assert cb.tally(mixed, "nz", 2.75, t0)["value"] is None                                       # 말이 갈리면(80% 미만) 넣지 않음


def test_official_series_parsers():
    fred = cb.parse_fred("observation_date,DFEDTARU\n2026-12-09,4.00\n2026-12-10,4.25\n2026-12-11,.\n")
    assert fred == [("2026-12-09", 4.0), ("2026-12-10", 4.25)]
    ecos = json.dumps({"StatisticSearch": {"row": [{"TIME": "20261127", "DATA_VALUE": "3.25"}, {"TIME": "20261126", "DATA_VALUE": "3.25"}, {"TIME": "20261125", "DATA_VALUE": "3"}]}})
    o = cb.observe(cb.parse_ecos(ecos), "ECOS", "u")
    assert (o["rate"], o["changed_on"], o["prev"], o["as_of"]) == (3.25, "2026-11-26", 3.0, "2026-11-27")
    assert cb.parse_ecos(json.dumps({"RESULT": {"CODE": "INFO-200"}})) == []
    bis = cb.parse_bis("REF_AREA,TIME_PERIOD,OBS_VALUE\nNZ,2026-12-09,2.75\nNZ,2026-12-10,3\nKR,2026-12-07,NaN\n")
    assert bis == {"nz": [("2026-12-09", 2.75), ("2026-12-10", 3.0)]}


def test_meeting_day_press_then_official():
    now = datetime(2026, 12, 9, 16, 37, tzinfo=UTC)
    t0 = cb.decided_at("nz", "2026-12-09")
    old = {"rate": 2.75, "as_of": "2026-12-04", "changed_on": "2026-09-03", "prev": 2.5, "src": "BIS", "url": "u"}       # 공식 통계는 아직 회의 전 날짜
    news = lambda b, d: [art("RBNZ hikes OCR to 3%", o, t0 + timedelta(hours=1)) for o in "ABC"] if b == "nz" else []  # noqa: E731
    a = cb.run(NOTES, None, now, {"nz": [old]}, news)
    nz = a["banks"]["nz"]
    assert nz["rate"] == 3.0 and nz["status"] == "press" and nz["last"] == {"date": "2026-12-09", "change": 0.25, "text": "2.75→3.00% 인상"}
    m = cb.merge(NOTES, a, now)["banks"]
    assert m["nz"]["rate_label"] == "OCR 3.00%" and m["nz"]["guidance_old"] and "pending" not in m["nz"]
    assert [x["date"] for x in m["nz"]["meetings"]] == ["2027-02-10", "2027-03-17"]
    # 며칠 뒤 공식 통계가 같은 숫자로 따라오면 '공식'으로
    new = {"rate": 3.0, "as_of": "2026-12-11", "changed_on": "2026-12-10", "prev": 2.75, "src": "BIS", "url": "u"}
    b = cb.run(NOTES, a, now + timedelta(days=9), {"nz": [new]}, news)["banks"]["nz"]
    assert b["status"] == "official" and b["last"]["date"] == "2026-12-09" and "outlets" not in b and b["confirmed_to"] == "2026-12-11"
    # 보도가 틀렸더라도 공식 통계가 이긴다
    wrong = {**new, "rate": 2.75, "changed_on": "2026-09-03", "prev": 2.5}
    c = cb.run(NOTES, a, now + timedelta(days=9), {"nz": [wrong]}, news)["banks"]["nz"]
    assert c["rate"] == 2.75 and c["status"] == "official"


def test_unknown_result_is_marked_not_guessed():
    now = datetime(2026, 12, 9, 16, 37, tzinfo=UTC)
    a = cb.run(NOTES, None, now, {}, lambda b, d: [])
    assert a["banks"]["nz"]["rate"] == 2.75
    m = cb.merge(NOTES, a, now)["banks"]["nz"]
    assert m["pending"]["date"] == "2026-12-09" and m["rate"] == 2.75 and all(x["date"] > "2026-12-09" for x in m["meetings"])
    # 뉴스 접속이 실패해도 멈추지 않는다
    def boom(b, d):
        raise OSError("no network")
    assert "nz" in cb.run(NOTES, None, now, {}, boom)["errors"]
    # 발표 시각 전에는 기다리는 회의가 아니다
    early = cb.merge(NOTES, a, datetime(2026, 12, 9, 0, 30, tzinfo=UTC))["banks"]["nz"]
    assert "pending" not in early and early["meetings"][0]["date"] == "2026-12-09"


def test_official_change_and_hold_without_press():
    us = {"rate": 4.125, "as_of": "2026-12-12", "changed_on": "2026-12-10", "prev": 3.875, "range": [4.0, 4.25], "src": "FRED", "url": "u"}
    a = cb.run(NOTES, None, datetime(2026, 12, 13, tzinfo=UTC), {"us": [us]}, lambda b, d: [])
    st = a["banks"]["us"]
    assert st["rate_label"] == "4.00–4.25%" and st["last"] == {"date": "2026-12-09", "change": 0.25, "text": "3.75–4.00→4.00–4.25% 인상"} and st["status"] == "official"
    held = cb.run(NOTES, a, datetime(2027, 1, 30, tzinfo=UTC), {"us": [{**us, "as_of": "2027-01-29"}]}, lambda b, d: [])["banks"]["us"]
    assert held["last"] == {"date": "2027-01-27", "change": 0, "text": "동결"} and held["rate"] == 4.125


def test_newer_notes_win_and_keep_words():
    a = {"updated_at": "x", "banks": {"nz": {"rate": 2.75, "rate_label": "OCR 2.75%", "last": {"date": "2026-10-28", "change": 0, "text": "동결"}, "status": "official", "src": "BIS", "url": "u"}}}
    n = {**NOTES, "banks": {"nz": {**NOTES["banks"]["nz"], "rate": 3.0, "rate_label": "OCR 3.00%", "last": {"date": "2026-12-09", "change": 0.25, "text": "2.75→3.00% 인상(합의)"}, "guidance_at": "2026-12-09"}}}
    m = cb.merge(n, a, datetime(2026, 12, 20, tzinfo=UTC))["banks"]["nz"]
    assert m["rate"] == 3.0 and "guidance_old" not in m and "status" not in m
    a["banks"]["nz"].update({"rate": 3.0, "last": {"date": "2026-12-09", "change": 0.25, "text": "2.75→3.00% 인상"}})
    m = cb.merge(n, a, datetime(2026, 12, 20, tzinfo=UTC))["banks"]["nz"]
    assert m["last"]["text"].endswith("(합의)") and m["status"] == "official"


def test_notes_file_is_complete():
    # 예약 작업이 고치는 파일. 회의가 지나갔거나 날짜 하나가 빠졌다고 매일 갱신이 멈추면 안 되므로 모양만 확인합니다.
    n = cb.load(cb.NOTES)
    if not n:
        pytest.skip("web/notes/cb.json 을 읽지 못함 — 화면은 cb-auto.json 값으로 뜹니다")
    for b in cb.BANKS:
        v = n["banks"][b]
        assert v["bias"] in ("hike", "hold", "cut") and (v.get("guidance_at") or n["generated_at"])
        days = [m["date"] for m in v.get("meetings") or []]
        assert all(len(d) == 10 for d in days) and days == sorted(days)
    assert all(x["url"].startswith("https://") for x in n.get("sources") or [])
