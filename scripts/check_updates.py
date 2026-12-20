#!/usr/bin/env python3
"""Scheduled scholarship page monitor (stdlib only).

Fetches each scholarship's monitorUrl, compares a normalized-text hash and key
signals (years, amounts, dates) with the previous snapshot, flags changes, and
rewrites the data files used by the static site. Contains no personal data.
"""
import datetime as dt
import hashlib
import json
import re
import sys
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TZ = dt.timezone(dt.timedelta(hours=8))
UA = "Mozilla/5.0 (compatible; ScholarshipTracker/1.0; +public-info-monitor)"
FRESH_DAYS = 14


class TextExtractor(HTMLParser):
    SKIP = {"script", "style", "noscript", "svg", "nav", "footer", "header", "form"}

    def __init__(self):
        super().__init__()
        self.parts, self.depth = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.depth += 1

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.depth:
            self.depth -= 1

    def handle_data(self, data):
        if not self.depth and data.strip():
            self.parts.append(data.strip())


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "en,zh-TW;q=0.8"})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            raw = r.read(2_000_000)
            charset = r.headers.get_content_charset() or "utf-8"
            return r.status, raw.decode(charset, errors="replace")
    except urllib.error.HTTPError as e:
        return e.code, ""
    except Exception:
        return 0, ""


def analyse(html):
    p = TextExtractor()
    try:
        p.feed(html)
    except Exception:
        pass
    text = re.sub(r"\s+", " ", " ".join(p.parts)).strip()
    signals = {
        "years": sorted(set(re.findall(r"\b20(?:2[6-9])\b", text)))[:10],
        "money": sorted(set(re.findall(r"(?:£|US\$|USD\s?|NT\$|新臺幣|新台幣)\s?[\d,]{3,}", text)))[:20],
        "dates": sorted(set(re.findall(r"\b\d{1,2}\s(?:January|February|March|April|May|June|July|August|September|October|November|December)\s20\d\d", text)))[:20],
        "closed": bool(re.search(r"applications? (?:are )?closed|closed for", text, re.I)),
    }
    return hashlib.sha256(text.encode("utf-8")).hexdigest(), signals, len(text)


def next_run(now):
    for add in range(0, 8):
        d = (now + dt.timedelta(days=add)).replace(hour=11, minute=0, second=0, microsecond=0)
        if d > now and d.weekday() in (1, 3, 5):  # Tue, Thu, Sat
            return d
    return now


def js_wrap(var, obj):
    return "window.%s = %s;\n" % (var, json.dumps(obj, ensure_ascii=False, indent=2))


def load(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def main():
    now = dt.datetime.now(TZ)
    iso = now.isoformat(timespec="seconds")
    sch = load(DATA / "scholarships.json", None)
    if not sch:
        print("scholarships.json missing", file=sys.stderr)
        return 1
    log = load(DATA / "update-log.json", {"entries": []})
    snaps = load(DATA / "snapshots.json", {})

    changes, baselined, failed = [], 0, 0
    for s in sch["scholarships"]:
        url = s.get("monitorUrl")
        if not url:
            continue
        status, html = fetch(url)
        s["lastCheckedAt"] = iso
        prev = snaps.get(s["id"])
        if status != 200 or not html:
            failed += 1
            if prev and prev.get("status") == 200:
                s["isRecentlyUpdated"] = True
                s["lastChangedAt"] = iso
                s["latestChangeNote"] = "官方頁面暫時無法讀取（HTTP %s），請手動確認最新狀態。" % status
                changes.append("%s：官方頁面暫時無法讀取（HTTP %s）" % (s["nameZh"], status))
            snaps[s["id"]] = {"status": status, "hash": (prev or {}).get("hash"), "signals": (prev or {}).get("signals"), "checkedAt": iso}
            continue
        h, sig, n = analyse(html)
        if not prev or not prev.get("hash"):
            baselined += 1
        elif prev["hash"] != h:
            diff = []
            ps = prev.get("signals") or {}
            for k, label in (("years", "年度"), ("money", "金額"), ("dates", "日期")):
                a, b = set(ps.get(k, [])), set(sig[k])
                if a != b:
                    add, rem = sorted(b - a), sorted(a - b)
                    if add:
                        diff.append("%s新增 %s" % (label, "、".join(add[:4])))
                    if rem:
                        diff.append("%s移除 %s" % (label, "、".join(rem[:4])))
            if ps.get("closed") != sig["closed"]:
                diff.append("頁面出現「已截止」字樣" if sig["closed"] else "頁面不再顯示「已截止」")
            note = "官方頁面內容有變動" + ("：" + "；".join(diff) if diff else "（細節未涉及年度、金額或日期，建議開啟官方頁面確認）") + "。"
            s["isRecentlyUpdated"] = True
            s["lastChangedAt"] = iso
            s["latestChangeNote"] = note
            changes.append("%s：%s" % (s["nameZh"], note))
        snaps[s["id"]] = {"status": status, "hash": h, "signals": sig, "length": n, "checkedAt": iso}

    # expire old "new" flags
    for s in sch["scholarships"]:
        if s.get("isRecentlyUpdated") and s.get("lastChangedAt"):
            try:
                age = now - dt.datetime.fromisoformat(s["lastChangedAt"])
                if age > dt.timedelta(days=FRESH_DAYS) and not any(s["nameZh"] in c for c in changes):
                    s["isRecentlyUpdated"] = False
            except ValueError:
                pass

    sch["meta"]["lastAutoCheckAt"] = iso
    sch["meta"]["nextScheduledCheckAt"] = next_run(now).isoformat(timespec="seconds")
    if changes:
        sch["meta"]["lastContentUpdateAt"] = iso

    summary = "自動巡檢完成：檢查 %d 個官方頁面，%d 項偵測到變動" % (len([x for x in sch["scholarships"] if x.get("monitorUrl")]), len(changes))
    if baselined:
        summary += "，%d 項建立比對基準" % baselined
    if failed:
        summary += "，%d 個頁面暫時無法讀取" % failed
    log.setdefault("entries", []).insert(0, {"at": iso, "type": "auto-check", "summary": summary + "。", "changes": changes})
    log["entries"] = log["entries"][:200]

    (DATA / "scholarships.json").write_text(json.dumps(sch, ensure_ascii=False, indent=2), encoding="utf-8")
    (DATA / "scholarships-data.js").write_text(js_wrap("SCHOLARSHIP_DATA", sch), encoding="utf-8")
    (DATA / "update-log.json").write_text(json.dumps(log, ensure_ascii=False, indent=2), encoding="utf-8")
    (DATA / "update-log-data.js").write_text(js_wrap("UPDATE_LOG_DATA", log), encoding="utf-8")
    (DATA / "snapshots.json").write_text(json.dumps(snaps, ensure_ascii=False, indent=2), encoding="utf-8")
    print(summary)
    return 0


if __name__ == "__main__":
    sys.exit(main())
