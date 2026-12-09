"""외국환거래규정 변경 감시 — 국가법령정보센터 원문 페이지 머리말의 [시행일][고시 번호]를 하루 한 번 확인.

바뀌면 web/data/rules-watch.json 의 history 맨 앞에 남기고(텔레그램 설정이 있으면 알림), 화면(limit.js)과
My Hub 알림이 '한도 숫자를 다시 확인하라'고 띄웁니다. 송금 한도 숫자 자체는 사람이 data/remit-rules.json 에서 고칩니다.
AI 0회. 실패해도 이전 값은 그대로 두고 error·fails 만 남깁니다.
"""
from __future__ import annotations

import json
import os
import re
import sys
import urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "web" / "data" / "rules-watch.json"
RULES = ROOT / "web" / "data" / "remit-rules.json"
UA = "FXRadarBot/1.0 (+https://github.com/dkwo284-max/FX_Radar)"
KST = timezone(timedelta(hours=9))

HEAD = re.compile(
    r"\[시행\s*(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.\]\s*\[\s*(\S+?)고시\s*제\s*(\d{4}-\d+)\s*호\s*,\s*"
    r"(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.\s*,\s*([^\]]+?)\s*\]"
)
SEQ = re.compile(r'id="admRulSeq"\s+value="(\d+)"')


def parse(html: str) -> dict | None:
    """원문 페이지에서 시행일·고시 번호·발령일·개정 종류·본문 일련번호를 뽑음."""
    m = HEAD.search(html)
    if not m:
        return None
    y, mo, d, issuer, no, py, pm, pd, kind = m.groups()
    s = SEQ.search(html)
    return {
        "eff": f"{int(y):04d}-{int(mo):02d}-{int(d):02d}",
        "issuer": issuer,
        "no": no,
        "pub": f"{int(py):04d}-{int(pm):02d}-{int(pd):02d}",
        "kind": kind.strip(),
        "seq": s.group(1) if s else None,
    }


def same(a: dict | None, b: dict | None) -> bool:
    return bool(a and b) and a.get("no") == b.get("no") and a.get("eff") == b.get("eff")


def update(prev: dict | None, cur: dict | None, today: str, url: str, name: str, error: str | None = None) -> tuple[dict, str | None]:
    """이전 상태와 이번 결과로 새 상태를 만듦. 바뀌었으면 알림 문장도 돌려줌."""
    out = dict(prev or {})
    out.update({"name": name, "url": url, "history": list((prev or {}).get("history", []))})
    if cur is None:
        out["error"] = error or "parse failed"
        out["fails"] = int((prev or {}).get("fails", 0)) + 1
        out["tried"] = today
        return out, None
    msg = None
    old = (prev or {}).get("current")
    if old and not same(old, cur):
        out["history"].insert(0, {"detected": today, "from": old, "to": cur})
        out["history"] = out["history"][:20]
        msg = (f"{name} 변경 감지: {old.get('issuer', '')}고시 제{old.get('no')}호(시행 {old.get('eff')}) → "
               f"제{cur['no']}호(시행 {cur['eff']}, {cur['kind']}). 송금 한도 숫자가 그대로인지 원문을 확인하세요.")
    out.update({"current": cur, "checked": today, "tried": today})
    out.pop("error", None)
    out["fails"] = 0
    return out, msg


def fetch(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html"})
    with urllib.request.urlopen(req, timeout=40) as r:
        return r.read().decode("utf-8", "replace")


def notify(text: str) -> None:
    tok, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if not (tok and chat):
        return
    body = json.dumps({"chat_id": chat, "text": "💱 FX Radar 규정 감시\n" + text + "\nhttps://dkwo284-max.github.io/FX_Radar/#send"}).encode()
    try:
        urllib.request.urlopen(urllib.request.Request(f"https://api.telegram.org/bot{tok}/sendMessage", data=body,
                                                      headers={"Content-Type": "application/json"}), timeout=20)
    except Exception as e:  # noqa: BLE001
        print("telegram failed:", e, file=sys.stderr)


def main(argv: list[str]) -> int:
    rules = json.loads(RULES.read_text(encoding="utf-8"))
    w = rules["watch"]
    prev = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else None
    today = datetime.now(KST).date().isoformat()
    if prev and prev.get("tried") == today and "--force" not in argv:
        print("rules-watch: already checked today")
        return 0
    cur, err = None, None
    try:
        cur = parse(fetch(w["url"]))
        if cur is None:
            err = "header not found"
    except Exception as e:  # noqa: BLE001
        err = f"{type(e).__name__}: {e}"[:200]
    state, msg = update(prev, cur, today, w["url"], w["name"], err)
    OUT.write_text(json.dumps(state, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("rules-watch:", json.dumps(state.get("current"), ensure_ascii=False), err or "", msg or "")
    if msg:
        notify(msg)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
