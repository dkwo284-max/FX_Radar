"""뉴질랜드 통계청이 지표 페이지에 적어 둔 다음 발표일을 web/notes/econ.json 에 이어 넣는다 (매일, AI 0회).

뉴질랜드는 다음 발표일을 한 번에 하나만 알려 준다. 발표가 지나면 그 시각을 past 로 옮기고 새 날짜를 넣는다.
페이지를 못 읽으면 그대로 둔다. 미국·한국은 연간 일정이 이미 들어 있어 건드리지 않는다.
"""
from __future__ import annotations

import html
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

FILE = Path(__file__).resolve().parents[1] / "web/notes/econ.json"
BASE = "https://www.stats.govt.nz/indicators/"
PAGES = {"nz-cpi": "consumers-price-index-cpi/", "nz-jobs": "unemployment-rate/", "nz-gdp": "gross-domestic-product-gdp/"}


def next_date(page: str) -> str | None:
    m = re.search(r'"NextUpdatedDate":"(\d{1,2} [A-Z][a-z]+ \d{4})"', html.unescape(page))
    if not m:
        return None
    try:
        d = datetime.strptime(m[1], "%d %B %Y")
    except ValueError:
        return None
    return d.replace(hour=10, minute=45, tzinfo=ZoneInfo("Pacific/Auckland")).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")


def roll(e: dict, at: str | None, now: datetime) -> bool:
    """지난 일정은 past 로, 새 날짜는 items 로. 바뀌었으면 True"""
    n, before = now.strftime("%Y-%m-%dT%H:%MZ"), json.dumps(e, sort_keys=True)
    items = e.get("items", [])
    q = int(m[1]) if items and (m := re.match(r"(\d)분기", items[-1].get("ref", ""))) else 0
    gone = [x for x in items if x["at"] <= n]
    e["past"] = sorted({*e.get("past", []), *(x["at"] for x in gone)})
    e["items"] = [x for x in items if x["at"] > n]
    if at and at > n:
        if e["items"]:
            e["items"][0]["at"] = at          # 같은 발표의 날짜가 바뀐 경우
        else:
            r = q % 4 + 1 if q else 0
            e["items"] = [{"at": at, **({"ref": f"{r}분기", "ref_en": f"Q{r}"} if r else {})}]
    return json.dumps(e, sort_keys=True) != before


def dump(d: dict) -> str:
    s = json.dumps(d, ensure_ascii=False, indent=1)
    s = re.sub(r'\{\s*("at": "[^"]+"),\s*("ref": "[^"]+"),\s*("ref_en": "[^"]+")\s*\}', r"{\1, \2, \3}", s)
    return re.sub(r'"past": \[([^\]]*)\]', lambda m: '"past": [' + " ".join(m[1].split()) + "]", s) + "\n"


def main() -> int:
    d, now, hit = json.loads(FILE.read_text(encoding="utf-8")), datetime.now(timezone.utc), []
    for e in d["events"]:
        if e["id"] not in PAGES:
            continue
        try:
            with urllib.request.urlopen(urllib.request.Request(BASE + PAGES[e["id"]], headers={"User-Agent": "Mozilla/5.0 (compatible; release-calendar-reader)"}), timeout=25) as r:
                at = next_date(r.read().decode("utf-8", "ignore"))
        except Exception as x:  # noqa: BLE001
            print(e["id"], "not read:", str(x)[:80])
            continue
        print(e["id"], at)
        # 발표가 지났는데 새 날짜를 못 읽은 날에는 분기 표시를 잃지 않도록 그대로 둔다
        if at and roll(e, at, now):
            hit.append(e["id"])
    if hit:
        FILE.write_text(dump(d), encoding="utf-8")
    print("changed:", hit or "none")
    return 0


if __name__ == "__main__":
    sys.exit(main())
