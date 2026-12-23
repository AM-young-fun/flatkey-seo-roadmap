"""Offline GSC + saved SERP change detection. Never writes daily, plans or rank history."""
import argparse
from collections import Counter, defaultdict
import datetime as dt
import hashlib
import json
from pathlib import Path
from zoneinfo import ZoneInfo

from analyze import (observed_language, link_verified_pages, ROOT, MARKETS, LOCALE, action, add, allowed, clean, compatible, dump,
                     group_metrics, locale, metric, proper, report, safe, section, shift,
                     repeated_window, sources, value, weekly_review)

DURATIONS = (7, 14, 28)
PACIFIC = ZoneInfo("America/Los_Angeles")


def identity(country, query, url):
    if (country in ("US", "ES", "BR") and proper(url) and locale(url) == LOCALE[country]
            and safe(query) and compatible(query)):
        return country, clean(query), url


def period(start, end):
    return [shift(start, i) for i in range((dt.date.fromisoformat(end) - dt.date.fromisoformat(start)).days + 1)]


def load_series(base, end, days, keys):
    """Missing rows and missing daily receipts are different gaps. Neither is zero."""
    daily = defaultdict(dict)
    complete = set()
    for date in sorted(days):
        path = base / "gsc-final" / (date + ".json")
        if date > end or not path.exists():
            continue
        receipt = value(path)
        expected = dict(date=date, startDate=date, endDate=date, dataState="final", type="web",
                        property="sc-domain:flatkey.ai", aggregationType="byPage",
                        dimensions=["country", "page", "query"], complete=True)
        if any(receipt.get(k) != v for k, v in expected.items()):
            continue
        seen = set()
        for r in receipt["rows"]:
            iso, url, query = r["keys"]
            key = MARKETS.get(iso.lower()), clean(query), url
            if key not in keys:
                continue
            raw = tuple(r["keys"])
            if (raw in seen or not isinstance(r["impressions"], int) or r["impressions"] <= 0
                    or not isinstance(r["clicks"], int) or r["clicks"] < 0
                    or not 0 < r["position"] < float("inf")):
                raise ValueError("Invalid saved GSC query")
            seen.add(raw)
            add(daily[key].setdefault(date, group_metrics()), r)
        complete.add(date)
    return daily, complete


def range_comparisons(path, day, end, complete, keys):
    """Require final dates AND two independent exact interval responses, never impute sparse days."""
    start = shift(end, -55)
    if not path.exists() or not set(period(start, end)) <= complete:
        return {}
    data = value(path)
    prop = "sc-domain:flatkey.ai"
    if (data.get("day"), data.get("property"), data.get("timeZone")) != (day, prop, "America/Los_Angeles"):
        return {}
    result = {}
    dates = {"before": (start, shift(end, -28)), "after": (shift(end, -27), end)}
    for iso in ("usa", "esp", "bra"):
        sides = {}
        for side, (first, last) in dates.items():
            matches = [r for r in data["ranges"] if r.get("country") == iso and r.get("period") == side]
            if len(matches) != 1:
                continue
            r = matches[0]
            f = dict(dimension="country", operator="equals", expression=iso)
            request = dict(startDate=first, endDate=last, type="web", dataState="final", aggregationType="byPage",
                           dimensions=["country", "page", "query"], rowLimit=25000, dimensionFilterGroups=[dict(filters=[f])])
            if (r.get("property") != prop or r.get("request") != request or r.get("status") != "ok"
                    or r.get("complete") is not True or not r.get("observedAt")
                    or not len(r["rows"]) <= r["sourceRowCount"] < 25000):
                continue
            seen, groups = set(), defaultdict(group_metrics)
            for row in r["rows"]:
                raw = tuple(row["keys"])
                country, url, keyword = raw
                if (raw in seen or country != iso or type(row["impressions"]) is not int or row["impressions"] <= 0
                        or type(row["clicks"]) is not int or row["clicks"] < 0 or not 0 < row["position"] < float("inf")):
                    raise ValueError("Invalid GSC period row")
                seen.add(raw)
                key = MARKETS[iso], clean(keyword), url
                if key in keys:
                    add(groups[key], row)
            sides[side] = groups
        if len(sides) == 2:
            for key in sides["before"].keys() & sides["after"].keys():
                row = dict(status="complete", days=28, start=start, end=end, beforeEnd=dates["before"][1],
                           afterStart=dates["after"][0], source="gsc-range")
                for side in dates:
                    m = sides[side][key]
                    row[side] = dict(clicks=m["clicks"], impressions=m["impressions"],
                                     ctr=round(100*m["clicks"]/m["impressions"], 2), position=metric(m,"position"))
                result[key] = row
    return result


def compare(series, complete, pivot, length, release=False):
    """For a release pivot omit that date. Rolling pivot is the last baseline date."""
    before_end = shift(pivot, -1) if release else pivot
    left = period(shift(before_end, 1-length), before_end)
    right = period(shift(pivot, 1), shift(pivot, length))
    result = dict(days=length, start=left[0], beforeEnd=left[-1], afterStart=right[0], end=right[-1])
    incomplete = [day for day in left+right if day not in complete]
    if incomplete:
        return dict(result, status="source-gap", missingDates=incomplete)
    absent = [day for day in left+right if day not in series]
    if absent:
        return dict(result, status="query-gap", missingDates=absent)
    for name, days in (("before", left), ("after", right)):
        totals = {k: sum(series[date][k] for date in days) for k in ("impressions", "clicks", "weighted")}
        result[name] = dict(clicks=totals["clicks"], impressions=totals["impressions"],
                            ctr=round(100*totals["clicks"]/totals["impressions"], 2),
                            position=metric(totals, "position"))
    return dict(result, status="complete")


def trend(comparison):
    if comparison["status"] != "complete":
        return None
    before, after = comparison["before"], comparison["after"]
    delta = after["clicks"] - before["clicks"]
    if abs(delta) >= 3 and before["impressions"] + after["impressions"] >= 15:
        return "增长加推" if delta > 0 else "点击下滑"
    exposure = after["impressions"] - before["impressions"]
    if abs(exposure) >= 10 and abs(exposure) >= before["impressions"] * .25:
        return "展示增长" if exposure > 0 else "展示下滑"
    return None


def snapshot_text(row):
    before, after = row["before"], row["after"]
    return (f"GSC Web 洛杉矶定稿 {row['start']} 至 {row['beforeEnd']} 对比 {row['afterStart']} 至 {row['end']}。"
            f"点击 {before['clicks']} → {after['clicks']}（{after['clicks']-before['clicks']:+}），"
            f"展示 {before['impressions']} → {after['impressions']}（{after['impressions']-before['impressions']:+}），"
            f"点击率 {before['ctr']}% → {after['ctr']}%，平均位置 {before['position']} → {after['position']}。")


def timestamp(raw):
    stamp = dt.datetime.fromisoformat(raw.replace("Z", "+00:00"))
    if stamp.tzinfo is None:
        raise ValueError("Missing timestamp offset")
    return stamp


def publications(root, unbound=None):
    """Keep exact versions across week rollover, even after a fresh plan stops listing them."""
    versions = {}
    for source in sorted(root.parent.glob("20??-??-??/plans.json")):
        if not shift(root.name, -119) <= source.parent.name <= root.name:
            continue
        plan = value(source)
        if plan.get("runDate") != source.parent.name or plan.get("asOf") != source.parent.name:
            continue
        for pub in plan.get("publications", []):
            if (pub.get("siteDomain") != "flatkey.ai" or pub.get("status") not in ("published", "verified")
                    or pub.get("kind") == "translation" or not pub.get("contentVersion")
                    or not pub.get("publishedAt") or not pub.get("taskId")):
                continue
            key = identity(pub.get("country"), pub.get("keyword"), pub.get("pageUrl"))
            if (not observed_language(pub.get("language")) or not proper(pub.get("pageUrl"))
                    or locale(pub["pageUrl"]) != pub["language"][:2].lower()):
                continue
            stamp = timestamp(pub["publishedAt"])
            record = dict(publishedAt=pub["publishedAt"], releaseDay=stamp.astimezone(PACIFIC).date().isoformat(),
                          version=pub["contentVersion"], taskId=pub["taskId"], sourceId=pub["id"])
            ref = pub["id"], pub["contentVersion"]
            if key:
                versions[ref] = dict(record, key=key)
                if unbound is not None:
                    unbound.pop(ref, None)
            elif unbound is not None and ref not in versions:
                # A localized edit often has no original target. Never infer one from its source task.
                unbound[ref] = dict(record, url=pub["pageUrl"], language=pub["language"],
                                    status="identity-gap", market=pub.get("country"),
                                    keyword=pub.get("keyword") if safe(pub.get("keyword")) else None)
    return sorted(versions.values(), key=lambda row: (row["releaseDay"], row["sourceId"], row["version"]))


def release_checks(rows, series, complete, cutoff, end):
    checks = []
    families = defaultdict(list)
    for row in rows:
        families[row["key"][2]].append(row)
    for row in rows:
        day = row["releaseDay"]
        for length in DURATIONS:
            due = shift(day, length)
            siblings = families[row["key"][2]]
            record = dict(row, days=length, due=due, superseded=any(o["releaseDay"] > day for o in siblings))
            if due > cutoff:
                record["status"] = "not-due"
            elif due > end:
                record["status"] = "awaiting-final"
            elif any(other["key"][2] == row["key"][2] and day <= other["releaseDay"] <= due
                     and other["version"] != row["version"] for other in siblings):
                record["status"] = "changed-version"
            else:
                record.update(compare(series.get(row["key"], {}), complete, day, length, release=True))
            checks.append(record)
    return checks


def prior_rank(root, current):
    """Use only a distinct older receipt for the same query, market and landing page."""
    previous = {}
    for file in sorted(root.parent.glob("20??-??-??/rank-history.json"), reverse=True):
        if file.parent.name >= root.name:
            continue
        for r in value(file):
            key = identity(r["market"], r["keyword"], r["url"])
            if (key in current and key not in previous and r.get("source") in ("SERP", "SERP + GSC")
                    and isinstance(r.get("rank"), int) and 1 <= r["rank"] <= 100 and r.get("checkedAt")):
                # Never reach past yesterday's identical capture to rediscover an old change.
                previous[key] = r if timestamp(r["checkedAt"]) < timestamp(current[key]["checkedAt"]) else None
        if len(previous) == len(current):
            break
    return {key:r for key,r in previous.items() if r is not None}


def next_step(kind):
    steps = {
        "展示增长": "先核点击是否同步增长，检查标题、摘要和首屏是否回答原词问题。保留有效段落，补一条同语内链并跟踪注册。",
        "展示下滑": "核同词其他承接页、索引、规范地址和近期改动。对照同市场前十和需求，确认掉量环节后修复原页。",
        "增长加推": "核对原词点击、注册和首次调用的增量来源。保留有效内容，测试一个相邻搜索意图和一条同语内链。",
        "点击下滑": "拆分展示与点击率变化，核同市场结果样式和原页版本，确认原因后改进标题、摘要或承接内容。",
        "排名提升": "核原页版本和点击转化，保护对应段落，补充相关页入口。",
        "排名下降": "复查同市场前十页面、收录与同词其他承接页，核对版本后沿原页修复。"
    }
    return steps[kind] + "按原授权送审。更新后第 7、14、28 天用原词、原市场和同页等长窗口复查。"


def add_release_signals(checks, review, day, end):
    """Retain the daily gaps. A separately observed exact interval may supply a new actionable comparison."""
    if not review or review["day"] != day or review["finalThrough"] != end:
        return []
    eligible = {}
    for row in checks:
        if row["status"] in ("source-gap", "query-gap") and not row["superseded"]:
            k = (row["taskId"], row["sourceId"], row["version"], row["days"], tuple(row["key"]))
            eligible[k] = row
    added = []
    for r in review["originalQueryWindows"] + review["followUpWindows"]:
        if r["status"] != "compared-final-window" or r.get("versionChanged"):
            continue
        scope = r["scope"]
        key = (r["taskId"], r["sourcePublicationId"], r["contentVersion"], r["days"],
               (scope["market"],scope["keyword"],scope["url"]))
        match = eligible.pop(key, None)
        if not match:
            continue
        before, after = r["scheduledWindow"]["before"], r["scheduledWindow"]["after"]
        if [before["start"],before["end"],after["start"],after["end"]] != [match[x] for x in ("start","beforeEnd","afterStart","end")]:
            raise ValueError("wrong release period")
        result = dict(match, status="complete", source="release-window", windowKey=r["windowKey"])
        for side in ("before","after"):
            m = r[side]["metrics"]
            result[side] = dict(clicks=m["clicks"], impressions=m["impressions"], ctr=round(100*m["ctr"],2),
                                position=round(m["averagePosition"],2))
        if trend(result):
            added.append(result)
    return added


def generate(base, day, output=None, review=None):
    root = base / "data" / day
    output = output or root
    output.mkdir(exist_ok=True, parents=True, mode=0o700)
    gsc, pages, ranks, known, words, *_ = sources(base, day)
    end = gsc["end"]
    reused = repeated_window(root,gsc)
    plan = value(root / "plans.json")
    daily = output / "daily.json"
    source = (daily if daily.exists() else root / "daily.json").read_bytes()
    original = json.loads(source)
    if (plan.get("asOf") != day or plan.get("runDate") != day or original["day"] != day or
            gsc["property"] != "sc-domain:flatkey.ai" or gsc["start"] != gsc["days"][0]):
        raise ValueError("Source identity mismatch")
    ranked = {(market, query, r["rankUrl"]): r for (market, query), r in ranks.items()
              if identity(market, query, r["rankUrl"]) and r["rankUrl"] in pages}
    keys = {k for k in known if identity(*k) and k[2] in pages} | set(ranked)
    candidates = weekly_review(root, plan["weeks"][1]["start"])
    reviewed = set()
    for item in candidates[1] if candidates else []:
        market = {"增量研究 · 英语":"US", "增量研究 · 西语":"ES", "增量研究 · 葡语":"BR"}.get(item.get("kind"))
        key = identity(market, item["title"], item.get("url"))
        if key and key[2] in pages:
            keys.add(key)
            reviewed.add(key)
            words.setdefault(key[:2], item["title"])
    active = defaultdict(set)
    for week in plan["weeks"]:
        for task in week["flatkeyTasks"]:
            key = identity(task.get("country"), task.get("keyword"), task.get("pageUrl"))
            if (key in keys and observed_language(task.get("language")) and task["language"][:2].lower() == LOCALE[key[0]]
                    and task["status"] not in ("verified", "cancelled", "rejected")):
                active[key].add(task["id"])
    unbound = {}
    releases = publications(root, unbound)
    dates = set(period(shift(end, -55), end))
    for row in releases:
        for n in DURATIONS:
            if shift(row["releaseDay"], n) <= end:
                dates.update(period(shift(row["releaseDay"], -n), shift(row["releaseDay"], n)))
    series, complete = load_series(base, end, dates, keys | {r["key"] for r in releases})
    checks = release_checks(releases, series, complete, gsc["cutoff"], end)
    range_file = output / "gsc-ranges.json"
    periods = range_comparisons(range_file if range_file.exists() else root / range_file.name, day, end, complete, keys)
    prior = prior_rank(root, ranked)
    existing = {(a["kind"], a.get("url"), a["title"]) for a in original["actions"]}
    evidence, actions = [], []
    for key in sorted(keys):
        market, query, url = key
        current = ranked.get(key)
        if not current and not series.get(key) and key not in periods:
            continue
        previous = prior.get(key)
        title = words[market, query] + " · " + market
        comparisons = [compare(series.get(key, {}), complete, shift(end, -n), n) for n in DURATIONS]
        readings = [dict(rank=r["rank"], checkedAt=r["checkedAt"]) for r in (previous,current) if r]
        rank_note = ("自然实查 " + " → ".join(f"{r['checkedAt'][:10]} 第 {r['rank']} 名" for r in readings) + "。"
                     if current else "无同页实查名次。")
        signals = {}
        for result in comparisons:
            kind = trend(result)
            if kind and not reused and (result["days"] != 28 or key not in periods):
                signals.setdefault(kind, []).append(snapshot_text(result))
        official = periods.get(key)
        if official and not reused and (kind := trend(official)):
            # Prefer the direct interval result for 28 days. Keep independent shorter signals.
            signals.setdefault(kind, []).append("按整段查询。" + snapshot_text(official))
        if previous and abs(previous["rank"] - current["rank"]) >= 5:
            diff = previous["rank"] - current["rank"]
            signals["排名提升" if diff > 0 else "排名下降"] = [f"同词同页变动 {diff:+} 位。"]
        evidence.append(dict(key=key, comparisons=comparisons, organic=readings, officialRange=official, signals=list(signals)))
        for kind, descriptions in signals.items():
            if (kind, url, title) in existing:
                continue
            tid = next(iter(active[key])) if len(active[key]) == 1 else None
            note = "周候选词，先复核原页意图。" if key in reviewed and key not in known else ""
            actions.append(action(kind,title,note + rank_note + "".join(descriptions),next_step(kind),
                                  url,tid,key=key))
    return write_reports(output, day, end, gsc["cutoff"], keys, evidence, checks, actions, complete, existing, reused, list(unbound.values()),
                         daily_hash=hashlib.sha256(source).hexdigest(), plans=plan, review=review)


def write_reports(output, day, end, cutoff, keys, evidence, checks, actions, complete, existing=(), reused=None, unbound=(), daily_hash=None, plans=None, review=None):
    coverage = {}
    for i, n in enumerate(DURATIONS):
        groups = Counter(row["comparisons"][i]["status"] for row in evidence)
        coverage[n] = dict(sourceDays=len(set(period(shift(end, 1-2*n), end)) & complete),
                           comparable=groups["complete"], missingQuery=groups["query-gap"])
    stats = Counter(r["status"] for r in checks)
    eligible = [r for r in checks if not reused and r["status"] == "complete" and not r["superseded"]]
    if not reused:
        eligible.extend(add_release_signals(checks,review,day,end))
    for row in eligible:
        market, query, url = row["key"]
        kind = trend(row)
        if (not kind or ((market, query, url) not in keys and row.get('source') != 'release-window') or
                any(k == kind and u == url and clean(t) == clean(query+" · "+market) for k,u,t in existing)):
            continue
        previous = next((a for a in actions if a["kind"] == kind and a["url"] == url
                         and clean(a["title"]) == clean(query + " · " + market)), None)
        note = f"发布 {row['releaseDay']} 后 {row['days']} 天。"+snapshot_text(row)
        if previous:
            previous["reason"] = (note + previous["reason"])[:490]
            if not previous.get("taskId"):
                previous["taskId"] = row["taskId"]
        else:
            actions.append(action(kind,query+" · "+market,note,next_step(kind),url,row["taskId"],key=row["key"]))
    if plans is not None:
        link_verified_pages(actions, plans, end)
    counts = Counter(a["kind"] for a in actions)
    gaps = []
    for row in checks:
        if row["status"] in ("not-due","complete"):
            continue
        market, keyword, url = row["key"]
        missing = row.get("missingDates", [])
        gaps.append(dict(row, market=market, keyword=keyword, url=url,
                         missingBefore=[d for d in missing if d < row["releaseDay"]],
                         missingAfter=[d for d in missing if d > row["releaseDay"]]))
    missing_links = [dict(row, dueDays=[n for n in DURATIONS if shift(row["releaseDay"], n) <= cutoff],
                          windows={n:shift(row["releaseDay"], n) for n in DURATIONS}) for row in unbound]
    dump(output/"movement-due-gaps.json", dict(day=day, cutoff=cutoff, finalThrough=end,
         timeZone="America/Los_Angeles", counts={n:sum(g["days"] == n for g in gaps) for n in DURATIONS},
         gaps=gaps, unbound=missing_links))
    detail = dict(day=day, end=end, cutoff=cutoff, reused=reused, coverage=coverage, outcomes=stats, kinds=counts,
                  observations=evidence, releases=checks)
    dump(output/"movement-evidence.json", detail)
    names = []
    summary = " · ".join(f"{k} {v} 项" for k,v in sorted(counts.items())) or "本轮未发现新的可比增长或下滑"
    windows = "。".join(f"{n} 天对比已核 {r['sourceDays']}/{2*n} 个定稿日，{r['comparable']} 组逐日有行"
                       for n,r in coverage.items())
    due = [row for row in missing_links if row["dueDays"]]
    queries = list(dict.fromkeys(g["keyword"]+" · "+g["market"] for g in gaps if g["status"] == "query-gap"))
    urls = list(dict.fromkeys(row["url"].removeprefix("https://flatkey.ai") for row in due))
    pending = (f"另有 {len(missing_links)} 条发布记录缺原词或市场绑定，其中 {len(due)} 条已到期。"
               f"已绑定原词的 {stats['query-gap']} 个窗口缺查询行，逐日缺证不计零。")
    if urls:
        pending += "到期未绑定样本页为 " + "、".join(urls[:2]) + "。"
    if queries:
        pending += "缺行原词示例有 " + "、".join(queries[:3]) + "。"
    sections = [
        section("滚动复查", windows+"。缺日期或任一日原词无行都不计算增减。展示变化不等于流量变化。"),
        section("信号条件", "英语美国与西语西班牙，按原词和实际承接页核对。点击变化至少 3 次且两期合计展示至少 15 次，或展示变化至少 10 次且幅度至少 25%。两次独立自然实查相差至少 5 位才提示。只在原页查证原因。"),
        section("上线后 7、14、28 天", f"按洛杉矶日排除发布当日。{stats['complete']} 个同版窗口可比，{stats['not-due']} 个未到期，"
                f"{stats['awaiting-final']} 个待定稿，{stats['query-gap']} 个原词缺行，{stats['source-gap']} 个日期缺证，"
                f"{stats['changed-version']} 个期间版本变更。范围限有原词、原市场和版本的发布回执。"),
        section("待核证据", pending),
    ]
    paired = sum(bool(r.get("officialRange")) for r in evidence)
    sections.append(section("28 天整段查询",f"对比 {shift(end,-55)} 至 {shift(end,-28)} 与 {shift(end,-27)} 至 {end}，"
        f"{paired} 组原词、主市场、承接页两期均有独立整段回执。逐日行不完整时单独看整段结果。缺行保留为空，变化不能直接归因于页面更新。"))
    if reused:
        sections.append(section("重复期", f"待核，不能判定真实下滑或增长。与 {reused} 相比定稿截止日未推进，保留原回执，不重复产生 GSC 增减任务。"))
    # Same-day retries retain existing action order, even after new interval evidence arrives.
    batch_file = output/"movement-batches.json"
    if batch_file.exists():
        batch = value(batch_file)
        order = {}
        for i, name in enumerate(batch["parts"]):
            if batch["day"] != day or name != ("movements" if i == 0 else f"movements-{i+1}"):
                raise ValueError("invalid prior batch")
            file = output/(name+".json")
            if file.exists() and hashlib.sha256(file.read_bytes()).hexdigest() == batch["sha256"][name]:
                for old in value(file)["actions"]:
                    order[old["id"]] = len(order)
        actions.sort(key=lambda item:order.get(item["id"],len(order)))
    parts = max(1,(len(actions)+59)//60)
    for i in range(parts):
        name = "movements" + (f"-{i+1}" if i else "")
        names.append(name)
        title = "增长加推与下滑改进" + (f" · {i+1}/{parts}" if parts>1 else "")
        item = report(day, "-"+name, title, summary, f"GSC Web 定稿至洛杉矶 {end} · 自然排名按原实查日",
                      sections, actions[60*i:60*i+60])
        dump(output/(name+".json"), item)
    hashes = {name: hashlib.sha256((output/(name+".json")).read_bytes()).hexdigest() for name in names}
    if daily_hash:
        hashes["daily"] = daily_hash
    dump(output/"movement-batches.json", dict(day=day, parts=names, sha256=hashes))
    return names


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--day",default=dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date().isoformat())
    parser.add_argument("--root",type=Path,default=ROOT)
    parser.add_argument("--output",type=Path)
    args = parser.parse_args()
    dt.date.fromisoformat(args.day)
    parts = generate(args.root, args.day, args.output)
    if args.output:
        print("Offline reports:", *parts)
    else:
        print("rtk proxy node .local/seo-rank-loop/dashboard.cjs publish", *parts)
