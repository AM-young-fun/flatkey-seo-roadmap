"""Validate Search Console Web CSV exports without extracting files or using a network client."""
import argparse
import csv
from datetime import date, datetime
from hashlib import sha256
from io import BytesIO, StringIO
import json
from math import isfinite
from pathlib import Path
import re
from urllib.parse import parse_qs, urlsplit
from zipfile import ZipFile
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
FOLDER = ROOT / ".local/seo-rank-loop/browser-sources"
LA = ZoneInfo("America/Los_Angeles")
MARKETS = {"US": ("usa", "美国"), "ES": ("esp", "西班牙"), "BR": ("bra", "巴西"), "JP": ("jpn", "日本")}
PROPERTIES = {"sc-domain:flatkey.ai", "sc-domain:mochichatbot.com", "sc-domain:jev-llm.com",
              "https://rackrate.org/", "https://modelfit.cc/", "sc-domain:rougecue.org"}
HEADERS = {"图表": "日期", "查询数": "热门查询", "网页": "排名靠前的网页", "国家_地区": "国家/地区"}
DIGEST = lambda raw: sha256(raw).hexdigest()


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def safe_page(value, prop):
    url = urlsplit(value)
    host = prop.removeprefix("sc-domain:")
    check(url.scheme in ("https", "http") and url.hostname and not url.port and
          url.username is None and url.password is None and not re.search(r"[\x00-\x20\\]", value) and
          (value.startswith(prop) if prop.startswith("https://") else
           (url.hostname == host or url.hostname.endswith("." + host))), "invalid_page_property")


def parse_report(raw, *, source_url, observed_at, market, day, visible_rows,
                 prop="sc-domain:flatkey.ai", page=None, query=None):
    check(len(raw) < 12_000_000 and prop in PROPERTIES and market in MARKETS, "invalid_scope")
    code, name = MARKETS[market]
    dt = date.fromisoformat(day)
    seen = datetime.fromisoformat(observed_at.replace("Z", "+00:00"))
    check(day == dt.isoformat() and seen.tzinfo is not None and seen <= datetime.now(LA)
          and dt < seen.astimezone(LA).date(), "invalid_observation_time")
    source = urlsplit(source_url)
    params = parse_qs(source.query, keep_blank_values=True, strict_parsing=True)
    expected = dict(resource_id=[prop], country=[code], time_granularity=["DAY"],
                    start_date=[day.replace("-", "")], end_date=[day.replace("-", "")],
                    breakdown=["query" if page is not None else "page"])
    check(page is None or query is None, "ambiguous_filter")
    if page is not None:
        safe_page(page, prop)
        expected["page"] = ["!" + page]
    if query is not None:
        check(isinstance(query, str) and query.strip(), "invalid_query")
        expected["query"] = ["!" + query]
    check(source.scheme == "https" and source.netloc == "search.google.com" and not source.fragment
          and source.path == "/search-console/performance/search-analytics"
          and params == expected, "ui_filter_mismatch")
    with ZipFile(BytesIO(raw)) as z:
        files = z.infolist()
        check(5 <= len(files) <= 12 and len(files) == len(set(z.namelist())) and
              sum(f.file_size for f in files) < 40_000_000 and
              all(f.filename.endswith(".csv") and not re.search(r"[/\\]", f.filename)
                  and not f.flag_bits & 1 for f in files), "invalid_zip")
        def rows(title):
            return list(csv.reader(StringIO(z.read(title + ".csv").decode("utf-8-sig"), newline=""), strict=True))
        header, *items = rows("过滤器")
        cn = f"{dt.year}年{dt.month}月{dt.day}日"
        check(header == ["过滤器", "值"] and all(len(t) == 2 for t in items), "filters")
        filters = dict(items)
        required = {"日期": cn + "-" + cn, "国家/地区": name}
        if page is not None:
            required["网页"] = page
        if query is not None:
            required["查询"] = query
        check(len(items) == len(filters) and filters.pop("搜索类型", None) in ("网页（基于文本）", "网页")
              and filters == required, "filter_mismatch")

        def table(title):
            head, *body = rows(title)
            check(head == [HEADERS[title], "点击次数", "展示", "点击率", "排名"], "invalid_columns")
            result, keys = [], set()
            for k, c, n, ctr, position in body:
                check(k.strip() and k not in keys, "duplicate_or_empty")
                keys.add(k)
                if title == "网页":
                    safe_page(k, prop)
                check(re.fullmatch(r"[0-9]+", c) and re.fullmatch(r"[0-9]+", n)
                      and re.fullmatch(r"[0-9]+(?:\.[0-9]+)?%", ctr), "invalid_counts")
                clicks, impressions, rank = int(c), int(n), float(position)
                check(0 <= clicks <= impressions < 2 ** 53 and impressions > 0 and isfinite(rank) and
                      rank > 0 and abs(float(ctr[:-1]) - clicks * 100 / impressions) <= .0051, "invalid_metrics")
                result.append([k, clicks, impressions, rank])
            return result
        chart, countries, pages, queries = (table(k) for k in ("图表", "国家_地区", "网页", "查询数"))
        check(len(chart) == len(countries) == 1 and chart[0][0] == day and countries[0][0] == name
              and chart[0][1:3] == countries[0][1:3], "chart_mismatch")
        visible = queries if page is not None else pages
        check(type(visible_rows) is int and visible_rows == len(visible) and 0 < visible_rows < 1000,
              "page_cap_or_truncation")
        if page is not None or query is not None:
            fixed = pages if page is not None else queries
            check(len(fixed) == 1 and fixed[0][0] == (page if page is not None else query)
                  and fixed[0][1:3] == chart[0][1:3], "fixed_dimension_conflict")
            return dict(schema="gsc-browser-detail-v1", source="Google Search Console browser UI",
                        property=prop, type="web", date=day, market=market, country=code,
                        sourceUrl=source_url, observedAt=observed_at, sourceHash=DIGEST(raw),
                        timeZone=LA.key, page=page, query=query, totals=chart[0][1:],
                        breakdown=expected["breakdown"][0], rows=visible, releaseAllowed=False)
        return dict(schema="gsc-browser-day-v1", source="Google Search Console browser UI",
                    property=prop, type="web", date=day, market=market, country=code, sourceUrl=source_url,
                    observedAt=observed_at, sourceHash=DIGEST(raw), timeZone="America/Los_Angeles",
                    site=chart[0][1:], pages=pages, queries=queries, queryCapped=len(queries) >= 1000,
                    pageView=[sum(r[k] for r in pages) for k in (1, 2)],
                    pageQueryAvailable=False, releaseAllowed=False)


def persist(path, raw):
    path.parent.mkdir(exist_ok=True, parents=True, mode=0o700)
    check(path.parent.resolve() == path.parent.absolute() and not path.is_symlink(), "unsafe_path")
    try:
        with open(path, "xb", opener=private_create) as out:
            out.write(raw)
    except FileExistsError:
        check(path.is_file() and path.read_bytes() == raw, "browser_evidence_conflict")
    check(path.read_bytes() == raw, "readback_mismatch")


def private_create(path, flags):
    import os
    return os.open(path, flags, 0o600)


def register(file, folder=FOLDER, **scope):
    check(file.is_file() and not file.is_symlink() and file.stat().st_size < 12_000_000, "invalid_export")
    raw = file.read_bytes()
    doc = parse_report(raw, **scope)
    payload = json.dumps(doc, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
    digest = DIGEST(payload)
    # Preserve competing bytes even if the existing day cannot be promoted.
    persist(folder/"raw"/(doc["sourceHash"]+".zip"), raw)
    persist(folder/"reports"/(digest+".json"), payload)
    detail = doc["schema"] == "gsc-browser-detail-v1"
    if detail:
        key = DIGEST(json.dumps([doc[k] for k in ("property", "market", "date", "page", "query")],
                                ensure_ascii=False, separators=(",", ":")).encode())
        pointer = folder/"details"/(key+".json")
    else:
        key = DIGEST((doc["property"]+"|"+doc["market"]+"|"+doc["date"]).encode())
        pointer = folder/"market-days"/(key+".json")
    if pointer.exists():
        check(pointer.is_file() and not pointer.is_symlink(), "unsafe_pointer")
        prior = json.loads(pointer.read_bytes())
        check(re.fullmatch(r"[a-f0-9]{64}", prior["digest"]), "invalid_digest")
        old = folder/"reports"/(prior["digest"]+".json")
        check(old.is_file() and not old.is_symlink() and DIGEST(old.read_bytes()) == prior["digest"], "changed_receipt")
        existing = json.loads(old.read_bytes())
        if existing["sourceHash"] == doc["sourceHash"]:
            check(all(existing[k] == v for k, v in doc.items() if k != "observedAt"), "browser_evidence_conflict")
            digest = prior["digest"]
    persist(pointer, json.dumps(dict(digest=digest), separators=(",", ":")).encode())
    if detail:
        return dict(digest=digest, market=doc["market"], date=doc["date"], breakdown=doc["breakdown"],
                    visible=len(doc["rows"]), totals=doc["totals"], releaseAllowed=False)
    return dict(digest=digest, market=doc["market"], date=doc["date"], site=doc["site"][:2],
                visible=len(doc["pages"]), pageView=doc["pageView"], queries=len(doc["queries"]),
                queryCapped=doc["queryCapped"], pageQueryAvailable=False, releaseAllowed=False)


def read_detail(folder, prop, market, day, page=None, query=None):
    """Reparse original ZIP bytes for the exact page or query selection."""
    check((page is None) != (query is None), "exact_detail_required")
    key = DIGEST(json.dumps([prop, market, day, page, query], ensure_ascii=False,
                            separators=(",", ":")).encode())
    def read(path, digest=None):
        check(path.is_file() and path.absolute()==path.resolve() and path.stat().st_size < 12_000_000,
              "missing_or_unsafe_detail")
        raw = path.read_bytes()
        check(not digest or DIGEST(raw)==digest, "changed_detail")
        return raw
    dg = json.loads(read(folder/"details"/(key+".json")))["digest"]
    check(re.fullmatch("[a-f0-9]{64}", dg), "invalid_digest")
    doc = json.loads(read(folder/"reports"/(dg+".json"), dg))
    original = doc["sourceHash"]
    check(re.fullmatch("[a-f0-9]{64}", original), "invalid_digest")
    parsed = parse_report(read(folder/"raw"/(original+".zip"), original), prop=prop, market=market,
                          day=day, page=page, query=query, observed_at=doc["observedAt"],
                          source_url=doc["sourceUrl"], visible_rows=len(doc["rows"]))
    check(parsed == doc, "detail_not_reproducible")
    return parsed


def paired(folder, prop, market, day, page, query):
    """Verify the shared cell only. Totals and visible lists remain separate."""
    forward = read_detail(folder, prop, market, day, page=page)
    reverse = read_detail(folder, prop, market, day, query=query)
    q = [r[1:] for r in forward["rows"] if r[0] == query]
    p = [r[1:] for r in reverse["rows"] if r[0] == page]
    check(len(q) == len(p) == 1 and q == p and forward["sourceHash"] != reverse["sourceHash"],
          "missing_or_conflicting_intersection")
    return dict(schema="gsc-browser-intersection-v1", property=prop, market=market, day=day,
                page=page, query=query, pageTotals=forward["totals"], queryTotals=reverse["totals"],
                visibleQueries=len(forward["rows"]), visiblePages=len(reverse["rows"]),
                clicks=p[0][0], impressions=p[0][1], position=p[0][2],
                sourceHashes=[forward["sourceHash"], reverse["sourceHash"]],
                observedAt=[forward["observedAt"], reverse["observedAt"]],
                fullCrossTab=False, releaseAllowed=False, claimAllowed=False)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    operation = parser.add_mutually_exclusive_group(required=True)
    operation.add_argument("--file", type=Path)
    operation.add_argument("--pair", action="store_true")
    parser.add_argument("--property", dest="prop", choices=sorted(PROPERTIES), required=True)
    parser.add_argument("--market", choices=sorted(MARKETS), required=True)
    parser.add_argument("--day", required=True)
    parser.add_argument("--observed-at")
    parser.add_argument("--source-url")
    parser.add_argument("--visible-rows", type=int)
    parser.add_argument("--page")
    parser.add_argument("--query")
    args = vars(parser.parse_args())
    if args.pop("pair"):
        if not args["page"] or not args["query"] or any(args[k] is not None for k in
                ("observed_at", "source_url", "visible_rows")):
            parser.error("--pair needs one exact --page and --query from archived exports")
        print(json.dumps(paired(FOLDER, args["prop"], args["market"], args["day"], args["page"], args["query"])))
    else:
        if not all(args[k] for k in ("observed_at", "source_url", "visible_rows")) or (args["page"] and args["query"]):
            parser.error("--file needs observation time, source URL, row count and at most one selection")
        print(json.dumps(register(**args)))
