"""Read existing local evidence for Flatkey blog decisions. Never schedule or publish."""
import argparse
from collections import defaultdict
from datetime import date, datetime, timedelta
import json
import os
from pathlib import Path
import re
import tempfile
from zoneinfo import ZoneInfo

PROJECT = Path(__file__).resolve().parents[2]
LOOP = PROJECT / ".local/seo-rank-loop"
MARKETS = json.loads((PROJECT/"scripts/lib/flatkey-blog-markets.json").read_text())
COUNTRIES = {"usa": "US", "esp": "ES", "bra": "BR"}
ROUTE = re.compile(r"^https://(?:www\.)?flatkey\.ai/(?:([a-z]{2}(?:-[a-z]{2})?)/)?blogs?(?:/|$)", re.I)
COMPARE = re.compile(r"\b(vs\.?|versus|compa(?:re|ring|rison|rar|rativa|ração|rado)|"
                     r"better|best|which|mejor(?:es)?|melhor(?:es)?|differenc\w*|diferenc\w*|diferenç\w*|"
                     r"alternatives?|alternativas?|upgrade|migration|migrar|cambiar|trocar)\b", re.I)
PRIVATE = re.compile(r"@|https?://|(?:sk|pk)-[a-z0-9_-]{12,}|[a-z0-9_]{48,}|(?:\d[ .+-]?){11,}|[\x00-\x1f]",re.I)


def base(tag):
    return (tag or "").strip().lower().replace("_", "-").split("-")[0]


def blog_language(url):
    match = ROUTE.match(url or "")
    return base(match[1] or "en") if match else None


def blog_task(task):
    return (task.get("siteDomain") == "flatkey.ai" and task.get("kind") not in {"technical", "review"}
            and (task.get("kind") == "blog" or task.get("pageType") == "blog" or blog_language(task.get("pageUrl")) is not None))


def market_ok(task):
    tag = (task.get("language") or "").strip().lower().replace("_", "-")
    lang = base(tag)
    market = MARKETS.get(lang)
    return (bool(market) and tag in (lang, lang+"-"+market.lower())
            and (not task.get("country") or task["country"].strip().upper() == market)
            and blog_language(task.get("pageUrl")) in (None, lang))


def expected_languages(row, all_locales):
    language = blog_language(row.get("url"))
    if language is None:
        return set(all_locales)
    if language not in MARKETS or base(row.get("language")) != language:
        return set()
    # Coverage is evidence only. It must never enqueue a missing translation.
    return set(MARKETS)


def read(path):
    return json.loads(path.read_text())


def evidence(folder):
    catalog = read(folder/"catalog.json")
    plan = read(folder/"plans.json")
    gsc = read(folder/"gsc.json")
    languages = defaultdict(set)
    for r in catalog["targets"]:
        if r.get("site") == "flatkey.ai" and r.get("wordLanguage") and r.get("languageStatus") != "mismatch":
            languages[r["country"],r["keyword"]].add(r["wordLanguage"])

    def query_language(country, word):
        known = languages.get((country, word), set())
        return next(iter(known)) if len(known) == 1 else None

    orders = []
    for week in plan["weeks"]:
        for task in week["flatkeyTasks"]:
            if not blog_task(task):
                continue
            raw = task.get("keyword")
            orders.append({k: task.get(k) for k in ("id","version","kind","status","keywordId","keyword","language",
                                                    "country","pageUrl","dueDate","contentVersion")} |
                          {"queryLanguage": task.get("wordLanguage") or query_language(task.get("country"), raw),
                           "inWritingScope": market_ok(task), "window": week["start"]})
    rows = defaultdict(lambda: [0,0,0])
    first, last = (date.fromisoformat(gsc[key]) for key in ("start","end"))
    if last < first or gsc["days"] != [(first+timedelta(days=i)).isoformat() for i in range((last-first).days+1)]:
        raise ValueError("Incomplete GSC date range")
    for day in gsc["days"]:
        data = read(folder.parent.parent/"gsc-final"/(day+".json"))
        if not (data.get("complete") and data["date"] == data["startDate"] == data["endDate"] == day
                and data["property"] == "sc-domain:flatkey.ai" and data["type"] == "web"
                and data["dataState"] == "final" and data["aggregationType"] == "byPage"
                and data["dimensions"] == ["country","page","query"]):
            raise ValueError("Unconfirmed GSC Web source "+day)
        seen = set()
        for row in data["rows"]:
            iso, url, word = row["keys"]
            country = COUNTRIES.get(iso.lower())
            if not country or not word.strip() or PRIVATE.search(word) or not url.startswith("https://flatkey.ai/"):
                continue
            if blog_language(url) is None and not COMPARE.search(word):
                continue
            key = country, url, word
            if key in seen:
                raise ValueError("Duplicate GSC row "+day)
            seen.add(key)
            a = rows[key]
            a[0] += row["impressions"]
            a[1] += row["clicks"]
            a[2] += row["impressions"]*row["position"]

    signals = []
    for (country,url,raw),(impressions,clicks,weighted) in sorted(rows.items(), key=lambda r: -r[1][0]):
        signals.append(dict(country=country,query=raw,queryLanguage=query_language(country,raw),url=url,
                            blogPageLanguage=blog_language(url),comparisonSignal=bool(COMPARE.search(raw)),
                            impressions=impressions,clicks=clicks,position=round(weighted/impressions,2) if impressions else None))
    return dict(markets=MARKETS, planReadAt=plan.get("observedAt"), planStatus=plan.get("status"),
                catalogReadAt=catalog.get("readAt"), orders=orders, source="GSC Web final by page",
                start=gsc["start"],end=gsc["end"],signals=signals)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--day",type=date.fromisoformat,default=datetime.now(ZoneInfo("Asia/Shanghai")).date())
    args = parser.parse_args()
    root = LOOP/"data"
    available = [f.parent for f in root.glob("20??-??-??/gsc.json") if f.parent.name <= args.day.isoformat()
                 and (f.parent/"catalog.json").exists() and (f.parent/"plans.json").exists()]
    if not available:
        parser.error("No local research snapshot. Keep the evidence gap explicit.")
    folder = max(available)
    result = evidence(folder)
    result["snapshot"] = folder.name
    dest = root/args.day.isoformat()/"blog-search-evidence.json"
    dest.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
    with tempfile.NamedTemporaryFile(mode="w",dir=dest.parent,delete=False,encoding="utf-8") as f:
        json.dump(result,f,ensure_ascii=False)
    os.replace(f.name,dest)
    print(dest, result["snapshot"],result["start"],result["end"],len(result["orders"]),len(result["signals"]))
