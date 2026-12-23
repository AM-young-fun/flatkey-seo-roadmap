"""Read saved final GSC responses only. No credentials, HTTP, task writes or provider calls."""
from collections import Counter
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
import hashlib
import json
import math
import os
import re
import tempfile
import unicodedata

LA = ZoneInfo("America/Los_Angeles")
PROP = "sc-domain:flatkey.ai"
STAGES = (7, 14, 28)
MARKETS = {"US": "usa", "ES": "esp", "BR": "bra"}
TITLES = ("原发布窗口复查", "译文页级观察")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read(path):
    return json.loads(path.read_bytes())


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def dump(path, data):
    encoded = json.dumps(data, ensure_ascii=False, sort_keys=True, indent=1, allow_nan=False) + "\n"
    with tempfile.NamedTemporaryFile("w", dir=path.parent, encoding="utf-8", delete=False) as f:
        f.write(encoded)
    os.replace(f.name, path)


def stamp(value):
    t = datetime.fromisoformat(value.replace("Z", "+00:00"))
    require(t.utcoffset() is not None, "timezone missing")
    return t


def shift(day, n):
    return (date.fromisoformat(day) + timedelta(days=n)).isoformat()


def windows(day, n):
    require(n in STAGES, "unexpected window")
    return dict(before=dict(start=shift(day, -n), end=shift(day, -1)),
                after=dict(start=shift(day, 1), end=shift(day, n)))


def identity(r):
    return r["taskId"], r.get("sourcePublicationId", r.get("sourceId")), r.get("contentVersion", r.get("version"))


def reference(key):
    return dict(zip(("taskId", "sourceId", "version"), key))


def check_release(row, pubs, market, keyword, url):
    key = identity(row)
    p = pubs[key]
    at = row.get("releaseAt", row.get("publishedAt"))
    language = row["language"]
    require(re.fullmatch(r"sha256:[0-9a-f]{64}", key[2]) and p["publishedAt"] == at
            and stamp(at).astimezone(LA).date().isoformat() == row["releaseDay"]
            and p["status"] in ("published", "verified") and p["siteDomain"] == "flatkey.ai"
            and p["pageUrl"] == url and p["language"] == language
            and re.fullmatch(r"https://flatkey\.ai/[^?#\s\\]*", url)
            and {"en":"US","es":"ES","pt":"BR"}.get(language.split("-")[0]) == market
            and (market == "ES") == url.startswith("https://flatkey.ai/es/")
            and (market == "BR") == url.startswith("https://flatkey.ai/pt/")
            and (market!="BR" or language in ("pt","pt-BR"))
            and (market!="US" or not re.match(r"https://flatkey\.ai/(?:ja|ru|zh|fr|de|vi|id|ko|it|ar)/",url)), "release mismatch")
    require(p["keyword"] == keyword and p["country"] == (market if keyword else None), "original identity mismatch")
    return key


def add_unique(mapping, key, val):
    require(key not in mapping or mapping[key] == val, "conflicting duplicate")
    mapping[key] = val


def load_schedule(paths):
    exact, locales, pages, receipts = {}, {}, {}, []
    for path in paths:
        source = read(path)
        original = path.parents[2]
        source_day = original.name
        require(source["day"] == source_day and source["timeZone"] == LA.key and source["schemaVersion"] == 1,
                "invalid delivery date")
        plans = read(original / "plans.json")
        require(plans["asOf"] == plans["runDate"] == source_day, "misdated release plan")
        pubs = {}
        for p in plans["publications"]:
            add_unique(pubs, (p["taskId"], p["id"], p["contentVersion"]), p)
        receipt = path.with_name("gsc-targeted.json")
        if receipt.exists():
            require(sha(receipt) == source["inputEvidence"]["gsc-targeted.json"], "targeted receipt hash changed")
            receipts.append(receipt)
        for row in source["originalQueryWindows"]:
            scope, day = row["scope"], row["releaseDay"]
            original_word = scope["originalKeyword"]
            require(scope["level"] == "query-page-market" and original_word and
                    " ".join(unicodedata.normalize("NFKC", original_word).casefold().split()) == scope["keyword"]
                    and row.get("causalAttribution") is None, "invalid original scope")
            key = check_release(row, pubs, scope["market"], original_word, scope["url"])
            for n in STAGES:
                bounds = windows(day, n)
                wid = hashlib.sha256(json.dumps([*key, n, scope, bounds], sort_keys=True).encode()).hexdigest()
                if n == row["days"]:
                    require(row["scheduledWindow"] == bounds and row["windowKey"] == wid, "window hash mismatch")
                record = dict(taskId=key[0], sourcePublicationId=key[1], contentVersion=key[2], releaseDay=day,
                              releaseAt=row["releaseAt"], language=row["language"], days=n, windowKey=wid,
                              scope=scope, scheduledWindow=bounds, causalAttribution=None)
                add_unique(exact, (*key, wid), record)
            require(row["days"] in STAGES and row.get("followUpWindows") == [
                dict(days=n, **windows(day,n)) for n in STAGES if n > row["days"]], "incorrect follow-up dates")
        by_key = {}
        for a in source["localePageWindows"]:
            key, n, day = a["key"], a["days"], a["releaseDay"]
            bounds = windows(day, n)
            require(key == f"{a['market']}|{a['url']}|{day}|{n}d" and a["keyword"] is None
                    and a["scope"] == "page-market" and a["attribution"] == "observational-only"
                    and a.get("delta") is None and a["timeZone"] == LA.key and a["property"] == PROP
                    and a["windows"] == {k:[v["start"],v["end"]] for k,v in bounds.items()}, "bad page scope")
            add_unique(by_key, key, a)
        linked = {}
        for row in source["localeReleaseVersions"]:
            day, market, url = row["releaseDay"], row["observationMarket"], row["url"]
            key = check_release(row, pubs, market, None, url)
            keys = [f"{market}|{url}|{day}|{n}d" for n in STAGES]
            require(sorted(keys) == sorted(row["observationKeys"]) and row["observationScope"] == "page-market"
                    and row["originalBinding"]["keyword"] is None and row["originalBinding"]["country"] is None,
                    "ambiguous translation")
            add_unique(locales, key, dict(taskId=key[0],sourcePublicationId=key[1],contentVersion=key[2],
                       publishedAt=row["publishedAt"],url=url,language=row["language"],releaseDay=day,
                       observationMarket=market,observationKeys=keys))
            for k in keys:
                linked.setdefault(k,set()).add(key)
        require(linked.keys() == by_key.keys(), "orphan page window")
        for k, refs in linked.items():
            a = by_key[k]
            require(refs == {identity(r) for r in a["releaseReferences"]}, "page version mismatch")
            add_unique(pages,k,dict(key=k, windowKey=k, scope="page-market", keyword=None, market=a["market"],
                       releaseDay=a["releaseDay"], days=a["days"], url=a["url"], attribution="observational-only",
                       releaseReferences=[reference(key) for key in sorted(refs)],
                       scheduledWindow=windows(a["releaseDay"],a["days"]), causalAttribution=None))
    return list(exact.values()), list(locales.values()), list(pages.values()), receipts


def rows(response, start, end, dims, agg, filters=None):
    req = response["request"]
    require(req["type"] == "web" and req["dataState"] == "final" and req["startDate"] == start
            and req["endDate"] == end and req["dimensions"] == dims and req["aggregationType"] == agg
            and req.get("dimensionFilterGroups", []) == (filters or []) and not req.get("startRow"), "bad GSC request")
    if response["status"] != "ok":
        return []
    require(response["result"]["responseAggregationType"] == agg, "wrong GSC aggregation")
    return response["result"].get("rows", [])


def metric(row):
    c, i, rate, position = (row[k] for k in ("clicks","impressions","ctr","position"))
    require(type(c) is int and type(i) is int and 0 <= c <= i and math.isfinite(position)
            and math.isclose(rate, c/i if i else 0, abs_tol=1e-8) and (position >= 1 if i else position == 0),
            "GSC metric mismatch")
    return dict(clicks=c, impressions=i, ctr=rate if i else None, averagePosition=position if i else None)


def side(bounds, response, filters, final):
    start, end = bounds["start"], bounds["end"]
    expected = {shift(start, i) for i in range((date.fromisoformat(end)-date.fromisoformat(start)).days+1)}
    daily = rows(response["daily"], start,end,["date"],"byPage",filters)
    total = rows(response["aggregate"], start,end,[],"byPage",filters)
    seen = {}
    for item in daily:
        d, = item["keys"]
        require(d in expected and d not in seen, "invalid daily receipt")
        seen[d] = metric(item)
    missing = sorted(expected - (seen.keys() & final))
    require(len(total) <= 1 and not any(r.get("keys") for r in total), "unexpected dimensions")
    if missing or not total:
        return dict(status="missing-evidence", missingDates=missing, metrics=None)
    actual = metric(total[0])
    require(all(actual[k] == sum(r[k] for r in seen.values()) for k in ("clicks","impressions")),
            "GSC totals conflict")
    if actual["impressions"]:
        position = sum(r["impressions"]*(r["averagePosition"] or 0) for r in seen.values()) / actual["impressions"]
        require(math.isclose(position,actual["averagePosition"],abs_tol=1e-5), "GSC position conflict")
    return dict(status="observed", metrics=actual, missingDates=[])


def lookup(r):
    return (r["scope"],r["url"],r["market"],r["keyword"],r["days"],
            tuple(sorted(identity(x) for x in r["references"])))


def collect(path, pending, evidence, cutoff):
    data = read(path)
    require(data["schemaVersion"] == 1 and data["property"] == PROP and data["timeZone"] == LA.key
            and data["day"] == path.parents[2].name and data["cutoff"] <= cutoff, "GSC receipt identity mismatch")
    if data["status"] not in ("read", "partial") or not data.get("coverage"):
        return
    coverage = data["coverage"]
    req = coverage["request"]
    checked = stamp(data["checkedAt"])
    require(req["endDate"] <= data["cutoff"] < checked.astimezone(LA).date().isoformat(), "GSC date mismatch")
    dates = rows(coverage, req["startDate"], req["endDate"], ["date"],"byProperty")
    final = {r["keys"][0] for r in dates}
    require(len(final) == len(dates) and all(req["startDate"] <= d <= req["endDate"] for d in final),
            "invalid property dates")
    seen = set()
    digest = sha(path)
    for index,t in enumerate(data["targets"]):
        # A single exact request can carry more than one source publication.
        group = lookup(t)
        refs = set(group[-1])
        require(len(refs) == len(group[-1]), "duplicate GSC publication")
        keys = [k for k in pending if k[:-1] == group[:-1] and set(k[-1]) <= refs]
        if not keys:
            continue
        require(not seen.intersection(keys), "duplicate GSC scope")
        seen.update(keys)
        q = pending[keys[0]]
        require(all(pending[k]["windows"] == q["windows"] for k in keys), "conflicting GSC windows")
        require(q["windows"]["after"]["end"] <= data["cutoff"], "window not complete")
        fields = [("page",q["url"]), ("country",MARKETS[q["market"]])]
        if q["keyword"]:
            fields.append(("query",q["keyword"]))
        filters = [dict(groupType="and",filters=[dict(dimension=k,operator="equals",expression=v) for k,v in fields])]
        measured = {k:side(bounds,t[k],filters,final) for k,bounds in q["windows"].items()}
        measured["sourceEvidence"] = dict(file=str(path.relative_to(path.parents[3])),sha256=digest,
                                         pointer=f"/targets/{index}", checkedAt=data["checkedAt"])
        complete = all(measured[s]["metrics"] is not None for s in ("before","after"))
        for key in keys:
            prior = evidence.get(key)
            if prior and all(prior[s]["metrics"] is not None for s in ("before","after")):
                if not complete or stamp(prior["sourceEvidence"]["checkedAt"]) > checked:
                    continue
            evidence[key] = json.loads(json.dumps(measured))



def extend_schedule(data, movement, exact):
    """Queue a newly due publication once, preserving its original page and all three windows."""
    grouped, pubs, newly_due, exclusions = {}, {}, {}, []
    existing = {identity(r):r for r in exact}
    for row in movement.get("releases", []):
        key = identity(row)
        require(row["days"] in STAGES and shift(row["releaseDay"],row["days"]) == row["due"], "wrong due date")
        add_unique(grouped.setdefault(key,{}),row["days"],row)
    wanted = set(grouped) - set(existing)
    for path in sorted(data.glob("20??-??-??/plans.json"),reverse=True):
        if not wanted or not shift(movement["day"],-119) <= path.parent.name <= movement["day"]:
            continue
        plan = read(path)
        if plan.get("asOf") != path.parent.name or plan.get("runDate") != path.parent.name:
            continue
        for p in plan.get("publications",[]):
            key = p.get("taskId"), p.get("id"), p.get("contentVersion")
            if key in wanted:
                pubs[key] = p
                wanted.remove(key)
    waiting = 0
    changes = set()
    for key, entries in grouped.items():
        entry = next(iter(entries.values()))
        day = entry["releaseDay"]
        market, word, url = entry["key"]
        for n,r in entries.items():
            require((r["releaseDay"], r["publishedAt"], r["key"]) == (day, entry["publishedAt"], entry["key"]),
                    "conflicting release scopes")
            if r["status"] == "changed-version":
                changes.add((*key,n))
        if key in existing:
            old = existing[key]
            require(old["releaseAt"] == entry["publishedAt"] and old["releaseDay"] == day and
                    old["scope"]["url"] == url and old["scope"]["keyword"] == word and old["scope"]["market"] == market,
                    "original release changed")
            continue
        if shift(day,7) > movement["cutoff"]:
            waiting += 1
            continue
        pub = pubs.get(key)
        if not pub or pub.get("kind") == "translation" or not pub.get("keyword") or not pub.get("language"):
            exclusions.append(dict(reference(key), reason="missing-original-publication"))
            continue
        require(market in MARKETS and word == " ".join(unicodedata.normalize("NFKC", pub["keyword"]).casefold().split()),
                "unconfirmed query")
        check_release(dict(entry,language=pub["language"]), pubs, market, pub["keyword"], url)
        scope = dict(level="query-page-market",url=url,keyword=word,originalKeyword=pub["keyword"],market=market)
        for n in STAGES:
            bounds = windows(day,n)
            wid = hashlib.sha256(json.dumps([*key,n,scope,bounds],sort_keys=True).encode()).hexdigest()
            newly_due[(*key,wid)] = dict(taskId=key[0],sourcePublicationId=key[1],contentVersion=key[2],
                       releaseAt=entry["publishedAt"], language=pub["language"],releaseDay=day,
                       windowKey=wid,days=n,scheduledWindow=bounds,scope=scope,causalAttribution=None)
    exact.extend(newly_due.values())
    for row in exact:
        if (*identity(row),row["days"]) in changes:
            row["versionChanged"] = True
    return dict(waitingFirstWindow=waiting,excludedReleases=exclusions)


def summarize(result):
    exact = result["originalQueryWindows"] + result["followUpWindows"]
    compared = [r for r in exact if r["status"] == "compared-final-window"]
    statuses = Counter(r["status"] for r in exact)
    pages = result["localePageWindows"]
    observed = [r for r in pages if r["status"] == "page-observed"]
    result["summary"] = dict(exactWindowStatuses=dict(statuses), originalQueries=len(result["originalQueryWindows"]),
            followUpWindows=len(result["followUpWindows"]), localeVersions=len(result["localeReleaseVersions"]),
            distinctPageObservations=len(pages), pageObservationsRead=len(observed),
            pendingRequests=len(result["pendingRequests"]))
    text = (f"洛杉矶定稿截至 {result['finalThrough']}。原词按发布前后各 7、14、28 天比较，排除发布当天。"
            f"{len(exact)-statuses['not-due']} 个窗口已到期，{len(compared)} 个可比，"
            f"{statuses['insufficient-query-sample']} 个缺有效展示样本。另有 {statuses['not-due']} 个未到期。")
    for row in compared[:3]:
        b, a = row["before"]["metrics"], row["after"]["metrics"]
        text += (f"{row['scope']['originalKeyword']} · {row['scope']['market']} {row['days']} 天，"
                 f"展示 {b['impressions']} → {a['impressions']}，点击 {b['clicks']} → {a['clicks']}，"
                 f"平均位置 {b['averagePosition']:.2f} → {a['averagePosition']:.2f}。")
    if result["excludedReleases"]:
        text += f"另有 {len(result['excludedReleases'])} 条待核原发布版本。"
    if statuses["changed-version"]:
        text += f"另有 {statuses['changed-version']} 个窗口跨版本，不作单次效果比较。"
    text += f"待补定稿回执 {len(result['pendingRequests'])} 个。仅作观察，不能据此归因。"
    note = (f"{len(result['localeReleaseVersions'])} 条译文版本按同一页面、市场与发布日合并为 "
            f"{len(pages)} 个窗口，已读 {len(observed)} 个。缺原词绑定，不能算作关键词增长。")
    for row in observed[:3]:
        b, a = row["before"]["metrics"], row["after"]["metrics"]
        note += (f"{row['market']} {row['url'][18:]} {row['days']} 天，展示 {b['impressions']} → "
                 f"{a['impressions']}，点击 {b['clicks']} → {a['clicks']}。")
    return [dict(title=k,body=v[:990]) for k,v in zip(TITLES,(text,note))]


def enrich(base, day, output):
    """Use archived release plans, then merge optional day-specific, read-only GSC receipts."""
    data, output = Path(base)/"data", Path(output)
    require(shift(day,0) == day, "invalid date")
    dirs = sorted(d/"foundation"/"growth" for d in data.glob("20??-??-??") if d.name <= day)
    paths = [d/"findings.json" for d in dirs if (d/"findings.json").is_file()]
    if not paths and not (output/"movement-evidence.json").exists():
        return None
    exact, locales, pages, receipts = load_schedule(paths)
    movement = read(output/"movement-evidence.json")
    cutoff,end = movement["cutoff"],movement["end"]
    require(movement["day"] == day and end <= cutoff < day, "source date mismatch")
    additional = extend_schedule(data,movement,exact)
    if not paths and not exact:
        return None
    result = dict(**additional,schemaVersion=1, day=day, sourceCutoff=cutoff, finalThrough=end, timeZone=LA.key,
                  originalQueryWindows=[r for r in exact if r["days"] == 7],
                  followUpWindows=[r for r in exact if r["days"] > 7],
                  localeReleaseVersions=locales, localePageWindows=pages, pendingRequests=[])
    links = {}
    for path in paths:
        for src in read(path)["originalQueryWindows"]:
            links[identity(src)] = src.get("growthTaskLinks",[])
    for r in exact:
        r["growthTaskLinks"] = links.get(identity(r),[])
    requests, evidence = {}, {}
    for r in exact+pages:
        if "releaseReferences" in r:
            scope = {k:r[k] for k in ("market","keyword","url")}
            scope.update(scope="page-market", references=r["releaseReferences"])
        else:
            scope = {k:r["scope"][k] for k in ("market","keyword","url")}
            scope.update(scope="query-page-market", references=[reference(identity(r))])
        q = dict(scope, windows=r["scheduledWindow"], windowKey=r["windowKey"], days=r["days"])
        add_unique(requests,lookup(q),q)
    receipts.extend(f for d in dirs for f in d.glob("release-gsc-targeted*.json"))
    for f in sorted(receipts):
        collect(f,requests,evidence,cutoff)
    recorded = {r["windowKey"]:r for r in exact+pages}
    require(len(recorded) == len(exact)+len(pages), "duplicate window key")
    for key,q in requests.items():
        r = recorded[q["windowKey"]]
        r.update(before=None,after=None,delta=None)
        due = q["windows"]["after"]["end"]
        if r.get("versionChanged"):
            r["status"] = "changed-version"
            continue
        if due > cutoff:
            r["status"] = "not-due"
            continue
        if due > end:
            r["status"] = "awaiting-final-gsc"
            continue
        if key in evidence:
            r.update(evidence[key])
        if any(not r[s] or r[s]["metrics"] is None for s in ("before","after")):
            r["status"] = "missing-evidence"
            result["pendingRequests"].append(q)
            continue
        b,a = r["before"]["metrics"],r["after"]["metrics"]
        if q["scope"] == "page-market":
            r["status"] = "page-observed"
        elif not b["impressions"] or not a["impressions"]:
            r["status"] = "insufficient-query-sample"
            for s in ("before","after"):
                if not r[s]["metrics"]["impressions"]:
                    r[s].update(status="explicit-zero-exposure", metrics=None)
        else:
            r["status"] = "compared-final-window"
            r["delta"] = {k:a[k]-b[k] for k in ("clicks","impressions","averagePosition")}
            r["delta"]["ctrPercentagePoints"] = (a["ctr"]-b["ctr"])*100
    sections = summarize(result)
    manifest = output/"movement-batches.json"
    batch = read(manifest)
    require(batch["day"] == day and batch["parts"], "wrong batch")
    reports = []
    for i,name in enumerate(batch["parts"]):
        require(name == ("movements" if i == 0 else f"movements-{i+1}"), "invalid movement part")
        file = output/(name+".json")
        require(sha(file) == batch["sha256"][name], "movement report changed")
        report = read(file)
        require(report["day"] == day and report["id"] == "seo-loop-"+day.replace("-","")+"-"+name, "wrong report")
        report["sections"] = [s for s in report["sections"] if s["title"] not in TITLES]+sections
        require(len(report["sections"]) <= 20, "too many sections")
        reports.append((file,report))
    dump(output/"release-windows.json",result)
    for file,report in reports:
        dump(file,report)
        batch["sha256"][file.stem] = sha(file)
    dump(manifest,batch)
    return result
