import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import rules_watch as rw  # noqa: E402

PAGE = """
  <input type="hidden" name="admRulSeq" id="admRulSeq" value="2100000289072" />
  <button type="button" id="hstView" class="btnBotPop" data-id="history1"> 외국환거래규정 [시행 2026. 12. 3.] [재정경제부고시 제2026-117호, 2026. 12. 3., 일부개정] </button>
  <p class="subTit">[시행 2026. 12. 3.] [재정경제부고시 제2026-117호, 2026. 12. 3., 일부개정]</p>
"""
URL, NAME = "https://www.law.go.kr/x", "외국환거래규정"


def test_parse_header():
    cur = rw.parse(PAGE)
    assert cur == {"eff": "2026-12-03", "issuer": "재정경제부", "no": "2026-117", "pub": "2026-12-03",
                   "kind": "일부개정", "seq": "2100000289072"}


def test_parse_old_ministry_and_missing():
    html = "[시행 2025. 1. 1.] [기획재정부고시 제2024-35호, 2024. 12. 30., 일부개정]"
    cur = rw.parse(html)
    assert cur["issuer"] == "기획재정부" and cur["no"] == "2024-35" and cur["eff"] == "2025-01-01" and cur["seq"] is None
    assert rw.parse("<html>점검 중</html>") is None


def test_update_first_run_and_no_change():
    cur = rw.parse(PAGE)
    st, msg = rw.update(None, cur, "2026-12-09", URL, NAME)
    assert msg is None and st["current"] == cur and st["history"] == [] and st["fails"] == 0
    st2, msg2 = rw.update(st, dict(cur), "2026-12-10", URL, NAME)
    assert msg2 is None and st2["history"] == [] and st2["checked"] == "2026-12-10"


def test_update_detects_change():
    old = rw.parse(PAGE)
    st, _ = rw.update(None, old, "2026-12-09", URL, NAME)
    new = dict(old, no="2027-3", eff="2027-01-15", kind="일부개정")
    st2, msg = rw.update(st, new, "2027-01-16", URL, NAME)
    assert msg and "제2026-117호" in msg and "제2027-3호" in msg
    assert st2["history"][0] == {"detected": "2027-01-16", "from": old, "to": new}


def test_update_failure_keeps_previous():
    cur = rw.parse(PAGE)
    st, _ = rw.update(None, cur, "2026-12-09", URL, NAME)
    st2, msg = rw.update(st, None, "2026-12-10", URL, NAME, "HTTPError 503")
    assert msg is None and st2["current"] == cur and st2["checked"] == "2026-12-09"
    assert st2["error"] == "HTTPError 503" and st2["fails"] == 1
    st3, _ = rw.update(st2, cur, "2026-12-11", URL, NAME)
    assert "error" not in st3 and st3["fails"] == 0
