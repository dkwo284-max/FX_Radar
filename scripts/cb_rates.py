"""기준금리 자동 확인 (AI 0회): 뉴질랜드 OCR · 한국 기준금리 · 미국 연방기금 목표범위.

왜 필요한가: 회의에서 금리가 바뀌었는데 사람이 고쳐 줄 때까지 화면이 옛 값을 보여 주던 일이 있었다.
어떻게 하나:
 1. 공식 통계를 읽는다 — 미국 FRED(목표범위), 한국 한국은행 ECOS(공개 sample 키, 한 번에 10줄), 세 나라 모두 BIS 정책금리.
    뉴질랜드는 바로 읽을 수 있는 공식 자료가 없고 BIS 는 1~2주 늦다.
 2. 회의가 끝났는데 공식 통계에 아직 없으면, 결정 발표 '뒤'에 나온 기사 제목(Google 뉴스 RSS)을 읽는다.
    서로 다른 언론 3곳 이상이 같은 숫자를 말하고 다른 숫자가 거의 없을 때만 '보도 기준(임시)'로 넣고, 공식 통계가 따라오면 '공식'으로 바꾼다.
 3. 둘 다 없으면 값을 지어내지 않는다. 화면은 '회의 결과 반영 전'이라고 표시하고 그 요인을 계산에서 뺀다.

결과는 web/data/cb-auto.json. 사람이 출처와 함께 적는 web/notes/cb.json(가이던스·회의 일정·점도표)과 merge() 로 합쳐 쓴다.
"""
from __future__ import annotations

import csv
import io
import json
import math
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NOTES = ROOT / "web" / "notes" / "cb.json"
OUT = ROOT / "web" / "data" / "cb-auto.json"
UA = "FXRadarBot/1.0 (+https://github.com/dkwo284-max/FX_Radar)"

BANKS = ("nz", "kr", "us")
# 결정이 나온 뒤라고 봐도 되는 시각(UTC, 회의 날짜 기준). 뉴질랜드 14시 · 한국 10시 전후 · 미국 동부 14시 — 서머타임까지 감안해 늦은 쪽
DECIDE_UTC = {"nz": 2, "kr": 2, "us": 19}
LABEL = {"nz": "OCR {0:.2f}%", "kr": "기준금리 {0:.2f}%"}
MIN_OUTLETS, MIN_SHARE = 3, 0.8
MAX_STEP = 0.75          # 한 번 회의에서 움직일 수 있다고 보는 최대 폭(%p). 이보다 먼 숫자는 다른 금리(대출 금리 등)로 본다
GUIDE_MAX = 75           # 가이던스는 다음 회의까지만 유효. 회의 일정이 빠졌어도 이 날수를 넘기면 쓰지 않는다


# ── 받아오기 ──────────────────────────────────────────────────

def get_text(url: str, timeout: int = 40, accept: str = "*/*") -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": accept})
    for wait in (6, 20, None):   # 서버 일시 오류(5xx)면 잠시 뒤 두 번 더
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310
                return r.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            if e.code < 500 or wait is None:
                raise
            time.sleep(wait)
    raise RuntimeError("받아오기 실패")


def parse_fred(text: str) -> list[tuple[str, float]]:
    out = []
    for row in list(csv.reader(io.StringIO(text)))[1:]:
        try:
            v = float(row[1])
        except (IndexError, ValueError):
            continue
        if math.isfinite(v):
            out.append((row[0], v))
    return out


def parse_ecos(text: str) -> list[tuple[str, float]]:
    out = []
    for r in ((json.loads(text).get("StatisticSearch") or {}).get("row") or []):
        t = str(r.get("TIME", ""))
        try:
            v = float(r["DATA_VALUE"])
        except (KeyError, TypeError, ValueError):
            continue
        if re.fullmatch(r"\d{8}", t) and math.isfinite(v):
            out.append((f"{t[:4]}-{t[4:6]}-{t[6:]}", v))
    return sorted(out)


def parse_bis(text: str) -> dict[str, list[tuple[str, float]]]:
    out: dict[str, list[tuple[str, float]]] = {}
    for r in csv.DictReader(io.StringIO(text)):
        try:
            v = float(r["OBS_VALUE"])
        except (KeyError, TypeError, ValueError):
            continue
        if math.isfinite(v):   # BIS 는 값이 없는 날을 NaN 으로 준다
            out.setdefault(str(r.get("REF_AREA", "")).lower(), []).append((r["TIME_PERIOD"], v))
    return {k: sorted(v) for k, v in out.items()}


def observe(points: list[tuple[str, float]], src: str, url: str, rng: tuple[float, float] | None = None) -> dict | None:
    """날짜순 값 → 지금 값·마지막 확인일·바뀐 첫날."""
    if not points:
        return None
    pts = sorted(points)
    as_of, rate = pts[-1]
    out = {"rate": rate, "as_of": as_of, "from": pts[0][0], "changed_on": None, "prev": None, "src": src, "url": url}
    for i in range(len(pts) - 1, 0, -1):
        if pts[i - 1][1] != rate:
            out["changed_on"], out["prev"] = pts[i][0], pts[i - 1][1]
            break
    if rng:
        out["range"] = list(rng)
    return out


def fetch_us(today: date) -> dict | None:
    since = (today - timedelta(days=200)).isoformat()
    u, lo = (parse_fred(get_text(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={s}&cosd={since}")) for s in ("DFEDTARU", "DFEDTARL"))
    low = dict(lo)
    mid = [(d, round((v + low[d]) / 2, 3)) for d, v in u if d in low]
    if not mid:
        return None
    last = mid[-1][0]
    return observe(mid, "FRED(연준 목표범위)", "https://fred.stlouisfed.org/series/DFEDTARU", (low[last], dict(u)[last]))


def fetch_kr(today: date) -> dict | None:
    a, b = (today - timedelta(days=9)).strftime("%Y%m%d"), today.strftime("%Y%m%d")
    pts = parse_ecos(get_text(f"https://ecos.bok.or.kr/api/StatisticSearch/sample/json/kr/1/10/722Y001/D/{a}/{b}/0101000"))
    return observe(pts, "한국은행 ECOS", "https://ecos.bok.or.kr/")


def fetch_bis(today: date) -> dict[str, dict]:
    since = (today - timedelta(days=200)).isoformat()
    q = urllib.parse.urlencode({"startPeriod": since, "format": "csv"})
    got = parse_bis(get_text(f"https://stats.bis.org/api/v1/data/WS_CBPOL/D.NZ+KR+US/all?{q}", accept="text/csv, */*"))
    return {b: o for b in BANKS if (o := observe(got.get(b, []), "BIS 정책금리 통계", "https://data.bis.org/topics/CBPOL"))}


# ── 기사 제목 읽기 ────────────────────────────────────────────

EN = {
    "up": r"hik(?:e|es|ed)|rais(?:e|es|ed)|lift(?:s|ed)?|increas(?:e|es|ed)|ups",
    "down": r"cut(?:s)?|lower(?:s|ed)?|slash(?:es|ed)?|trim(?:s|med)?|reduc(?:e|es|ed)",
    "hold": r"hold(?:s)?|held|keep(?:s)?|kept|leav(?:e|es)|left|maintain(?:s|ed)?|paus(?:e|es|ed)|stand(?:s)? pat",
}
EN_ACT = re.compile(r"\b(?:(?P<up>%s)|(?P<down>%s)|(?P<hold>%s))\b" % (EN["up"], EN["down"], EN["hold"]), re.I)
# 동사 바로 앞이 이러면 결정이 아니라 전망·주장
EN_MODAL = re.compile(r"\b(?:to|will|would|may|might|could|should|must|can|won't|not|expected|expects?|likely|set|tipped|poised|urges?|if|when|before|after|did|does|whether)\s+(?:\w+\s+){0,2}$", re.I)
EN_SKIP = re.compile(r"\b(?:forecast(?:s|ers)?|preview|ahead of|poll|survey|predict(?:s|ed)?|bets?|odds|mortgage|home loans?|term deposits?|lending rates?|floating|minutes)\b|\?", re.I)
EN_BANK = {
    "nz": (re.compile(r"\bRBNZ\b|\bOCR\b|official cash rate|Reserve Bank of New Zealand|New Zealand(?:'s)? (?:central|reserve) bank", re.I),
           re.compile(r"\bRBA\b|Australia|\bRBI\b|India|Fiji|\bFed\b|Federal Reserve|\bECB\b|Bank of (?:Canada|England|Japan|Korea)|\b(?:ANZ|ASB|BNZ|Westpac|Kiwibank|TSB|SBS)\b (?:cuts?|raises?|hikes?|lifts?|drops?)", re.I)),
    "us": (re.compile(r"\bFed\b|Federal Reserve|\bFOMC\b", re.I),
           re.compile(r"\bRBNZ\b|\bRBA\b|\bECB\b|Bank of (?:Canada|England|Japan|Korea)|Hong Kong|\bHKMA\b|Saudi|\bUAE\b|Qatar|Kuwait|Bahrain|Goolsbee|Hammack|Waller|Bowman|Schmid|Musalem|Daly|Kashkari", re.I)),
}
EN_PCT = r"(\d{1,2}(?:\.\d{1,3})?)\s*(?:%|per\s?cent|percent|pc\b)"
EN_BPS = re.compile(r"(\d{1,3})\s*(?:bps?\b|bp\b|basis[\s-]points?)", re.I)
EN_RANGE = re.compile(r"(\d(?:\.\d{1,2})?)\s*%?\s*(?:-|–|—|to)\s*(\d(?:\.\d{1,2})?)\s*(?:%|per\s?cent|percent)", re.I)

KO_BANK = re.compile(r"한은|한국은행|금통위|금융통화위")
KO_SKIP = re.compile(r"전망|예상|예측|가능성|할까|될까|하나|관측|유력|앞두고|앞둔|D-\d|할 듯|이번 주|이번주|내일|모레|인상론|인하론|압박|촉각|기로|갈림길|주목|연준|FOMC|美|일본은행|日銀|日|ECB|RBA|RBNZ|뉴질랜드|주담대|대출금리|예금금리|\?|？|이냐|시나리오|설문|응답")
KO_ACT = re.compile(r"(?P<up>인상|올려|올렸|올린)|(?P<down>인하|내려|내렸|내린)|(?P<hold>동결)")
KO_PCT = re.compile(r"(\d(?:\.\d{1,2})?)\s*%(?!\s*(?:p|P|포인트))")
KO_MOVE = re.compile(r"(\d(?:\.\d{1,2})?)\s*(?:%\s*)?(?:p\b|P\b|포인트)")


def _ok_level(v: float, cur: float) -> bool:
    return abs(v * 4 - round(v * 4)) < 1e-6 and 0 <= v <= 15 and abs(v - cur) <= MAX_STEP + 1e-9


def read_en(title: str, bank: str, cur: float) -> float | None:
    """영어 제목 하나가 말하는 새 금리(없거나 애매하면 None). 미국은 목표범위의 가운데 값."""
    want, other = EN_BANK[bank]
    if not want.search(title) or other.search(title) or EN_SKIP.search(title):
        return None
    m = EN_ACT.search(title)
    if not m or EN_MODAL.search(title[: m.start()]):
        return None
    act = m.lastgroup
    base = cur - 0.125 if bank == "us" else cur          # 미국은 하단으로 견주고 마지막에 0.125 를 더한다
    level = None
    if bank == "us":
        r = EN_RANGE.search(title)
        if r:
            a, b = float(r.group(1)), float(r.group(2))
            if abs(b - a - 0.25) > 1e-6 or not _ok_level(a, base):
                return None
            level = a
    else:
        found = [float(x) for x in re.findall(EN_PCT, title, re.I)]
        cand = [x for x in found if _ok_level(x, base)]
        if cand:
            level = cand[-1] if act != "hold" else (base if base in cand else cand[-1])
    step = None
    b = EN_BPS.search(title)
    if b:
        step = int(b.group(1)) / 100
    elif re.search(r"\bquarter\b", title, re.I):
        step = 0.25
    elif re.search(r"\bhalf\b", title, re.I):
        step = 0.5
    sign = {"up": 1, "down": -1, "hold": 0}[act]
    if act == "hold":
        val = base if level is None else level
        if abs(val - base) > 1e-6:
            return None
    else:
        by_step = None if step is None else base + sign * step
        if level is not None and by_step is not None and abs(level - by_step) > 1e-6:
            return None
        val = level if level is not None else by_step
        if val is None or (val - base) * sign <= 0 or not _ok_level(val, base):
            return None
    return round(val + (0.125 if bank == "us" else 0), 3)


def read_ko(title: str, cur: float) -> float | None:
    """한국어 제목 하나가 말하는 한국은행 새 기준금리(없거나 애매하면 None)."""
    if not KO_BANK.search(title) or KO_SKIP.search(title):
        return None
    acts = {m.lastgroup for m in KO_ACT.finditer(title)}
    if len(acts) != 1:
        return None
    act = acts.pop()
    move = KO_MOVE.search(title)
    step = float(move.group(1)) if move else 0.25 if "베이비스텝" in title else 0.5 if "빅스텝" in title else None
    found = [float(x) for x in KO_PCT.findall(title)]
    cand = [x for x in found if _ok_level(x, cur)]
    sign = {"up": 1, "down": -1, "hold": 0}[act]
    if act == "hold":
        return None if cand and cur not in cand else cur
    level = cand[-1] if cand else None
    by_step = None if step is None else round(cur + sign * step, 3)
    if level is not None and by_step is not None and abs(level - by_step) > 1e-6:
        return None
    val = level if level is not None else by_step
    return val if val is not None and (val - cur) * sign > 0 and _ok_level(val, cur) else None


def parse_rss(xml: str) -> list[dict]:
    out = []
    for it in ET.fromstring(xml).iter("item"):
        title, src = (it.findtext("title") or "").strip(), (it.findtext("source") or "").strip()
        if src and title.endswith(f" - {src}"):
            title = title[: -len(src) - 3].strip()
        elif " - " in title and not src:
            title, src = title.rsplit(" - ", 1)
        try:
            at = parsedate_to_datetime(it.findtext("pubDate") or "").astimezone(timezone.utc)
        except (TypeError, ValueError):
            continue
        out.append({"title": title, "outlet": src or "?", "at": at, "link": (it.findtext("link") or "").strip()})
    return out


def tally(items: list[dict], bank: str, cur: float, since: datetime, until: datetime | None = None) -> dict:
    """발표 뒤 제목만 읽어 언론사별 한 표. 3곳 이상 + 80% 이상이 같은 숫자일 때만 value 를 준다."""
    votes: dict[str, float] = {}
    used: list[dict] = []
    for x in sorted(items, key=lambda i: i["at"]):
        if x["at"] < since or (until and x["at"] > until) or x["outlet"] in votes:
            continue
        v = read_ko(x["title"], cur) if bank == "kr" else read_en(x["title"], bank, cur)
        if v is not None:
            votes[x["outlet"]] = v
            used.append({**x, "v": v})
    count: dict[float, int] = {}
    for v in votes.values():
        count[v] = count.get(v, 0) + 1
    if not count:
        return {"value": None, "votes": {}, "used": used}
    top, n = max(count.items(), key=lambda kv: kv[1])
    ok = n >= MIN_OUTLETS and n / len(votes) >= MIN_SHARE
    return {"value": top if ok else None, "votes": {str(k): c for k, c in count.items()}, "used": used,
            "outlets": [u["outlet"] for u in used if u["v"] == top][:6]}


NEWS = {"nz": ("RBNZ OCR", "en-NZ", "NZ", "NZ:en"), "us": ("Fed interest rate decision", "en-US", "US", "US:en"), "kr": ("한국은행 기준금리 금통위", "ko", "KR", "KR:ko")}


def fetch_news(bank: str, day: str) -> list[dict]:
    q, hl, gl, ceid = NEWS[bank]
    d = date.fromisoformat(day)
    s = f"{q} after:{d - timedelta(days=1)} before:{d + timedelta(days=4)}"
    return parse_rss(get_text("https://news.google.com/rss/search?" + urllib.parse.urlencode({"q": s, "hl": hl, "gl": gl, "ceid": ceid})))


# ── 상태 갱신 ─────────────────────────────────────────────────

def decided_at(bank: str, day: str) -> datetime:
    return datetime.fromisoformat(day).replace(hour=DECIDE_UTC[bank], tzinfo=timezone.utc)


def pending(bank: str, meetings: list[dict], last: str | None, now: datetime) -> dict | None:
    """발표 시각이 지났는데 아직 결과가 반영되지 않은 가장 이른 회의."""
    for m in sorted(meetings or [], key=lambda x: x.get("date", "")):
        d = m.get("date", "")
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", d) and d > (last or "") and decided_at(bank, d) <= now:
            return {"date": d, "kind": m.get("kind", "")}
    return None


def label(bank: str, rate: float, rng: list[float] | None = None) -> str:
    if bank == "us":
        lo, hi = rng or (rate - 0.125, rate + 0.125)
        return f"{lo:.2f}–{hi:.2f}%"
    return LABEL[bank].format(rate)


def text(bank: str, old: float | None, new: float) -> str:
    if old is None or abs(new - old) < 1e-9:
        return "동결"
    a, b = (label(bank, old), label(bank, new)) if bank == "us" else (f"{old:.2f}", f"{new:.2f}%")
    return f"{a.rstrip('%')}→{b} {'인상' if new > old else '인하'}"


def step_official(bank: str, st: dict, obs: dict | None, meetings: list[dict]) -> dict:
    """공식 통계 한 벌을 지금 상태에 반영한다. 통계가 상태보다 옛날이면 건드리지 않는다."""
    if not obs or st.get("rate") is None:
        return st
    st, last = dict(st), dict(st.get("last") or {})
    ld, src = last.get("date") or "", {"src": obs["src"], "url": obs["url"]}
    after = (date.fromisoformat(ld) + timedelta(days=1)).isoformat() if ld else ""
    if abs(obs["rate"] - st["rate"]) > 1e-9:
        ch = obs.get("changed_on")
        newer = ch and ch > ld                                   # 상태에 없는 새 변경
        fixes = obs["as_of"] > after and not newer               # 같은 결정인데 숫자가 다름 → 공식이 맞다
        if not (newer or fixes):
            return st
        if newer:
            near = [m["date"] for m in meetings if m.get("date", "") <= ch and (date.fromisoformat(ch) - date.fromisoformat(m["date"])).days <= 3]
            last = {"date": max(near) if near else ch}
        old = obs.get("prev") if obs.get("prev") is not None else st["rate"]
        last.update({"change": round(obs["rate"] - old, 3), "text": text(bank, old, obs["rate"])})
        st.update({"rate": obs["rate"], "rate_label": label(bank, obs["rate"], obs.get("range")), "last": last, "status": "official", **src})
        st.pop("outlets", None)
        ld = last["date"]
        after = (date.fromisoformat(ld) + timedelta(days=1)).isoformat()
    # 값이 같은 채로 지나간 회의는 동결로 확정(발표 다음 날 값까지 나온 뒤에만)
    held = [m["date"] for m in meetings if ld < m.get("date", "") and (date.fromisoformat(m["date"]) + timedelta(days=1)).isoformat() <= obs["as_of"]]
    if held:
        st.update({"last": {"date": max(held), "change": 0, "text": "동결"}, "status": "official", **src})
        st.pop("outlets", None)
    elif obs["as_of"] >= after and st.get("status") != "official":
        st.update({"status": "official", **src})
        st.pop("outlets", None)
    if obs["as_of"] >= after:
        st["confirmed_to"] = max(st.get("confirmed_to") or "", obs["as_of"])
    return st


def step_press(bank: str, st: dict, day: str, t: dict) -> dict:
    """공식 통계가 아직 없는 회의에 보도 집계를 임시로 넣는다."""
    if t.get("value") is None:
        return st
    old, new = st["rate"], t["value"]
    return {**{k: v for k, v in st.items() if k not in ("src", "url", "confirmed_to")}, "rate": new, "rate_label": label(bank, new),
            "last": {"date": day, "change": round(new - old, 3), "text": text(bank, old, new)}, "status": "press", "outlets": t["outlets"]}


def merge(notes: dict | None, auto: dict | None, now: datetime | None = None) -> dict | None:
    """사람이 적은 노트 + 자동 확인 → 화면·계산에 쓰는 한 벌.

    은행마다: 더 최근 결정을 담은 쪽을 쓰고(같은 날이면 숫자는 공식 통계, 설명은 노트), 지나간 회의는 목록에서 빼고,
    결과를 아직 모르는 회의가 있으면 pending, 가이던스가 직전 결정보다 앞서면 guidance_old 를 남긴다."""
    if not notes or not notes.get("banks"):
        return None
    now = now or datetime.now(timezone.utc)
    out = {**notes, "banks": {}}
    for b, n in notes["banks"].items():
        a, v = ((auto or {}).get("banks") or {}).get(b) or {}, dict(n)
        ad, nd = (a.get("last") or {}).get("date") or "", (n.get("last") or {}).get("date") or ""
        if a.get("rate") is not None and (ad > nd or (ad == nd and a.get("status") == "official")):
            same = ad == nd and abs(a["rate"] - (n.get("rate") if n.get("rate") is not None else -99)) < 1e-9
            v.update({"rate": a["rate"], "rate_label": a.get("rate_label") or n.get("rate_label")})
            if not same:
                v["last"] = a.get("last")
        if ad >= nd:
            v.update({k: a[k] for k in ("status", "src", "url", "outlets", "confirmed_to") if a.get(k)})
        last = (v.get("last") or {}).get("date")
        g = str(v.get("guidance_at") or notes.get("generated_at") or "")[:10]
        v["guidance_at"] = g or None
        if last and g and g < last:
            v["guidance_old"] = True
        p = pending(b, v.get("meetings") or [], last, now)
        if p:
            v["pending"] = p
        if b in BANKS:   # 지나간 회의와 결과를 기다리는 회의는 '다가오는 회의'에서 뺀다
            v["meetings"] = [m for m in v.get("meetings") or [] if re.fullmatch(r"\d{4}-\d{2}-\d{2}", m.get("date", ""))
                             and m["date"] > (last or "") and decided_at(b, m["date"]) > now]
        out["banks"][b] = v
    return out


def load(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return None


def run(notes: dict, auto: dict | None, now: datetime, official: dict[str, list[dict]], news) -> dict:
    """이전 상태에 이번 확인을 더해 새 상태를 만든다. news(bank, day) → 기사 목록."""
    out = {"updated_at": now.isoformat(timespec="minutes"), "banks": {}, "errors": {}}
    for b in BANKS:
        n = (notes.get("banks") or {}).get(b)
        if not n:
            continue
        m = merge({**notes, "banks": {b: n}}, auto, now)["banks"][b]
        st = {k: m[k] for k in ("rate", "rate_label", "last", "status", "src", "url", "outlets", "confirmed_to") if m.get(k) is not None}
        meets = n.get("meetings") or []
        for obs in official.get(b) or []:
            st = step_official(b, st, obs, meets)
        for _ in range(3):   # 밀린 회의가 여러 번이면 오래된 것부터
            p = pending(b, meets, (st.get("last") or {}).get("date"), now)
            if not p:
                break
            try:
                t = tally(news(b, p["date"]), b, st["rate"], decided_at(b, p["date"]))
            except Exception as e:  # noqa: BLE001
                out["errors"][b] = f"뉴스 {str(e)[:100]}"
                break
            print(f"{b} {p['date']} 보도 집계: {t['votes']} → {t['value']}")
            if t["value"] is None:
                break
            st = step_press(b, st, p["date"], t)
        out["banks"][b] = st
    return out


def main() -> int:
    now = datetime.now(timezone.utc)
    notes, prev = load(NOTES), load(OUT)
    if not notes:
        print("::warning::cb.json 을 읽지 못함")
        return 0
    official: dict[str, list[dict]] = {b: [] for b in BANKS}
    errors = {}

    def grab(name, fn):
        try:
            return fn()
        except Exception as e:  # noqa: BLE001
            errors[name] = str(e)[:120]
            print(f"::warning::{name}: {str(e)[:120]}")
            return None

    for b, o in (grab("BIS", lambda: fetch_bis(now.date())) or {}).items():
        official[b].append(o)
    for b, name, fn in (("us", "FRED", fetch_us), ("kr", "ECOS", fetch_kr)):
        o = grab(name, lambda fn=fn: fn(now.date()))
        if o:
            official[b].append(o)
    out = run(notes, prev, now, official, fetch_news)
    out["errors"].update(errors)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    for b, v in out["banks"].items():
        print(b, v.get("rate_label"), v.get("last"), v.get("status"), v.get("src") or v.get("outlets"), "확인", v.get("confirmed_to"))
    return 0


# 이미 결과를 아는 회의로 제목 읽기를 시험해 보는 점검용: python scripts/cb_rates.py --probe
KNOWN = [("nz", "2026-10-28", 2.75, 2.75), ("nz", "2026-12-09", 2.75, 3.0), ("kr", "2026-11-26", 3.0, 3.25),
         ("us", "2026-10-28", 3.875, 3.875), ("us", "2026-12-09", 3.875, 4.125)]


def probe() -> int:
    today = datetime.now(timezone.utc).date()
    for name, fn in (("FRED", fetch_us), ("ECOS", fetch_kr), ("BIS", fetch_bis)):
        try:
            print(name, json.dumps(fn(today), ensure_ascii=False))
        except Exception as e:  # noqa: BLE001
            print(name, "실패:", str(e)[:200])
    bad = 0
    for b, day, before, after in KNOWN:
        try:
            items = fetch_news(b, day)
        except Exception as e:  # noqa: BLE001
            print(b, day, "뉴스 실패:", str(e)[:200])
            bad += 1
            continue
        since = decided_at(b, day)
        t = tally(items, b, before, since)
        first = tally(items, b, before, since, since + timedelta(hours=16))   # 같은 날 저녁 갱신에 보이는 만큼
        early = tally([{**x, "at": since} for x in items if x["at"] < since], b, before, since)   # 발표 전 제목이 섞이면?
        verdict = "맞음" if t["value"] == after else "모름" if t["value"] is None else "틀림"
        bad += verdict == "틀림"
        print(f"[{verdict}] {b} {day} 기사 {len(items)} · 표 {t['votes']} → {t['value']} (정답 {after}) · 16시간 안 {first['votes']} → {first['value']} · 발표 전 제목만 {early['votes']} → {early['value']}")
        for u in t["used"][:14]:
            print("   ", u["at"].strftime("%m-%d %H:%M"), u["v"], "|", u["outlet"], "|", u["title"][:120])
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(probe() if "--probe" in sys.argv else main())
