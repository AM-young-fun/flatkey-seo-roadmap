"""Verify an original GA4 Exploration CSV against the observed UI and prior period totals."""
import argparse
import csv
import hashlib
import json
import re
from collections import Counter
from datetime import date, datetime, timedelta
from io import StringIO
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo
from gsc_browser_daily import check, persist

LA = ZoneInfo("America/Los_Angeles")
COUNTRIES = ("US", "ES", "BR", "JP")
FILTERS = ["国家/地区 ID 匹配正则表达式 ^(US|JP|ES|BR)$", "带来会话的默认渠道组 完全匹配 Organic Search",
           "事件名称 完全匹配 sign_up_success"]
HEADER = ["日期", "国家/地区 ID", "着陆页 + 查询字符串", "用户总数", "事件数"]
REPORT = "Flatkey 四国自然搜索日采-每日自然搜索注册（四国）"


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def verify(raw, evidence, reference):
    obs, ref = json.loads(evidence), json.loads(reference)
    start, end = (date.fromisoformat(obs[k]) for k in ("start", "end"))
    at = datetime.fromisoformat(obs["observedAt"].replace("Z", "+00:00"))
    url = urlsplit(obs["sourceUrl"])
    check(len(raw) < 5_000_000 and obs.get("sourceHash") == digest(raw), "browser_export_changed")
    check(obs["provider"] == "ga4" and obs["property"] == "541304395" and
          url.scheme == "https" and url.netloc == "analytics.google.com" and url.path == "/analytics/web/"
          and re.fullmatch(r"/analysis/a[0-9]+p541304395/edit/[\w-]+", url.fragment)
          and obs["report"] == REPORT and obs["uiFilters"] == FILTERS and obs["availablePercent"] == 100
          and obs["entryHostnameVerified"] is False and obs["releaseAllowed"] is False, "wrong_registration_scope")
    check(at.tzinfo is not None and at <= datetime.now(LA) and end < at.astimezone(LA).date() and
          end - start == timedelta(days=6), "invalid_registration_period")
    reference_time = datetime.fromisoformat(ref["observedAt"].replace("Z", "+00:00"))
    check(ref["schema"] == "browser-ga4-registrations-v1" and
          ref["property"] == obs["property"] and ref["timeZone"] == LA.key and
          ref["source"] == "Google Analytics 4 browser UI" and ref["reportedEvent"] == "sign_up_success"
          and ref["channel"] == "^Organic Search$" and ref["availablePercent"] == 100
          and ref["event"] == "^(sign_up|sign_up_success)$" and ref["host"] == r"^(www\.|console\.)?flatkey\.ai$"
          and reference_time.tzinfo is not None and end < reference_time.astimezone(LA).date()
          and reference_time <= datetime.now(LA)
          and ref["start"] == obs["start"] and ref["end"] == obs["end"], "reference_scope")
    for row in [ref, *ref["markets"], *ref["days"]]:
        check(all(type(row[k]) is int and row[k] >= 0 for k in ("events", "users"))
              and row["users"] <= row["events"], "reference_counts")
    check(all(row["market"] in COUNTRIES and start.isoformat() <= row["date"] <= end.isoformat()
              and date.fromisoformat(row["date"]).isoformat() == row["date"] for row in ref["days"]),
          "reference_days")
    rows = list(csv.reader(StringIO(raw.decode("utf-8-sig"), newline=""), strict=True))
    sep = ["# " + "-" * 40]
    check(len(rows) >= 9 and rows[:7] == [sep, ["# flatkey"], ["# " + REPORT], [f"# {start:%Y%m%d}-{end:%Y%m%d}"],
                       sep, [], HEADER], "registration_filters_or_columns")
    check(rows[7][:3] == ["", "", ""] and rows[7][5:] == ["总计"] and
          all(type(obs[k]) is int and obs[k] >= 0 for k in ("users", "events", "visibleRows")) and
          rows[7][3:5] == [str(obs["users"]), str(obs["events"])] and obs["users"] <= obs["events"],
          "registration_total")
    details = rows[8:]
    while details and not details[-1]:
        details.pop()
    check(len(details) == obs["visibleRows"] and 0 < len(details) < 500, "registration_incomplete")
    by_day, by_market, seen, paths = Counter(), Counter(), set(), []
    for day, market, path, users, events in details:
        dt = datetime.strptime(day, "%Y%m%d").date()
        check(day == dt.strftime("%Y%m%d") and start <= dt <= end and market in COUNTRIES and
              all(re.fullmatch(r"\d+", n) for n in (users, events)) and
              0 <= int(users) <= int(events) <= obs["events"], "invalid_registration_row")
        key = (day, market, path)
        check(key not in seen, "duplicate_registration_row")
        seen.add(key)
        by_day[dt.isoformat(), market] += int(events)
        by_market[market] += int(events)
        # Keep paths private. Do not export query strings, free-form IDs or a guessed entry hostname.
        safe = bool(re.fullmatch(r"/(?!/)[a-z0-9/-]{0,255}", path) and not re.search(r"\d{8,}|[a-f0-9]{24,}", path))
        paths.append(dict(date=dt.isoformat(), market=market, path=path if safe else None,
                          users=int(users), events=int(events), landingHost=None))
    check(sum(by_market.values()) == obs["events"] and
          max(p["users"] for p in paths) <= obs["users"] <= sum(p["users"] for p in paths), "registration_truncated")
    check(obs["users"] == ref["users"] and obs["events"] == ref["events"] and len(ref["markets"]) == 4
          and set(t["market"] for t in ref["markets"]) == set(COUNTRIES)
          and all(t["events"] == by_market[t["market"]] for t in ref["markets"]), "market_totals_conflict")
    daily = {(t["date"], t["market"]): t["events"] for t in ref["days"]}
    check(len(daily) == len(ref["days"]) and all(daily.get(k) == v for k, v in by_day.items())
          and all(v == 0 or by_day.get(k) == v for k, v in daily.items()), "market_days_conflict")
    # Compare bounds only. A visitor may have multiple landing pages or countries.
    for row in [ref, *ref["markets"], *ref["days"]]:
        counts = [p["users"] for p in paths if ("date" not in row or p["date"] == row["date"])
                  and ("market" not in row or p["market"] == row["market"])]
        check(max(counts, default=0) <= row["users"] <= sum(counts), "reference_unique_users")
    return dict(schema="ga4-browser-path-check-v1", sourceHash=digest(raw), observationHash=digest(evidence),
                comparisonHash=digest(reference), start=obs["start"], end=obs["end"], observedAt=obs["observedAt"],
                selection="session organic / sign_up_success / four countries",
                eventsByCountry=dict(by_market), users=obs["users"], events=obs["events"], paths=paths,
                observedMarketDays=len(by_day), entryHostnameVerified=False, releaseAllowed=False,
                registrationAttribution="path_only", productionWrite=False)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    for name in ("file", "observation", "reference", "out"):
        ap.add_argument("--" + name, required=True, type=Path)
    arg = ap.parse_args()
    files = (arg.file, arg.observation, arg.reference)
    check(all(p.is_file() and not p.is_symlink() and p.stat().st_size < 5_000_000 for p in files), "unsafe_input")
    raw, evidence, reference = (p.read_bytes() for p in files)
    result = verify(raw, evidence, reference)
    folder = arg.out.resolve()
    for blob, ext in ((raw, "csv"), (evidence, "json"), (reference, "json")):
        persist(folder/"raw"/(digest(blob)+"."+ext), blob)
    body = json.dumps(result, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
    dest = folder/"path-checks"/(digest(body)+".json")
    persist(dest, body)
    print(json.dumps(dict(receipt=str(dest), count=len(result["paths"]), events=result["events"],
                          users=result["users"], eventsByCountry=result["eventsByCountry"], productionWrite=False)))
