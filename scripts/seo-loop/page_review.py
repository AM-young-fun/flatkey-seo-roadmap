"""Inspect only URLs already selected for on-site follow-up. No external redirects."""
from collections import Counter
from datetime import datetime, timezone, timedelta
from hashlib import sha256
from analyze import SITE, proper, locale, section, value, dump
from locales import reads, code

HEADING = "原页复核"
PREFIX = "【原页复核】"
BJT = timezone(timedelta(hours=8))


def same_url(actual, expected):
    if expected == SITE + "/" and actual == SITE:
        return True
    return actual == expected


def checked(probe, url, day):
    try:
        t = datetime.fromisoformat(probe["at"].replace("Z", "+00:00"))
        return (probe.get("url") == url and t.tzinfo is not None and t.astimezone(BJT).date().isoformat() == day
                and t <= datetime.now(BJT))
    except (KeyError, ValueError, AttributeError):
        return False


def basic(row, url, day):
    return (checked(row, url, day) and row.get("status") == 200 and row.get("noindex") is False
            and same_url(row.get("canonical"), url) and bool((row.get("h1") or "").strip())
            and code(row.get("lang")) == locale(url))


def inspect(item, evidence, day):
    url = item["url"]
    row = evidence.get(url, {})
    if not checked(row, url, day) or not row.get("status"):
        return "unknown", "尚未取得当日原页回执。先查请求与来源状态。"
    status = row["status"]
    if 300 <= status < 400:
        to = row.get("destination")
        destination = "，实际跳至 " + to[len(SITE):][:90] if proper(to) else "，站内目标尚待核实"
        follow = ("保留历史详情和原链接，分别复核公开目录和控制台可用性，不能用列表代替详情。"
                  if "/models/" in url else "核对原搜索意图与跳转规则，确认是否有可承接的具体页面，保留已核准的旧址映射。")
        return "redirect", f"原页 HTTP {status}{destination}。" + follow
    if not basic(row, url, day):
        return "check", f"原页 HTTP {status}，复核规范网址、语言、标题和索引指令，先排查技术问题。"
    lang = "es" if item["title"].endswith(" · ES") else "en" if item["title"].endswith(" · US") else None
    if lang and locale(url) != lang:
        alt = row.get("alternates", {}).get(lang)
        second = evidence.get(alt, {})
        if (proper(alt) and locale(alt) == lang and basic(second, alt, day)
                and second.get("alternates", {}).get(locale(url)) == url):
            return "alternate", "实查命中其他语种。同页目标语种地址 "+alt[len(SITE):][:110]+" 返回 200，双向语言标记一致。分开核两页的原词展示与内链。"
        return "mismatch", "实际命中页与原词语种不符。目标语种的原页、规范链接及双向语言标记仍需核实。"
    return "ok", "原页 200，规范链接、语种和主标题已核，未见 noindex。"


def enrich(folder, day, evidence=None):
    manifest = value(folder/"movement-batches.json")
    names = ["daily", *manifest["parts"]]
    if manifest["day"] != day or len(names) < 2 or names[1:] != [
            "movements" if not i else f"movements-{i+1}" for i in range(len(names)-1)]:
        raise ValueError("invalid movement batches")
    reports = {}
    files = {name: folder/(name+".json") for name in names}
    for name, file in files.items():
        if sha256(file.read_bytes()).hexdigest() != manifest["sha256"][name]:
            raise ValueError("mixed report versions")
        data = value(file)
        if data["day"] != day:
            raise ValueError("wrong report date")
        reports[name] = data
    targets = {a["url"] for r in reports.values() for a in r["actions"] if proper(a.get("url"))}
    if evidence is None:
        evidence = reads(targets)
        alternates = {row.get("alternates", {}).get(lang) for url,row in evidence.items()
                      for lang in ("en","es") if locale(url) not in ("en","es")}
        evidence.update(reads({u for u in alternates if proper(u) and locale(u) in ("en","es")} - targets))
    checked_items = []
    for name, report in reports.items():
        counts = Counter()
        for item in report["actions"]:
            if item.get("url") not in targets:
                continue
            state, message = inspect(item, evidence, day)
            counts[state] += 1
            original = item["next"].split(PREFIX, 1)[0].rstrip()
            if len(original+PREFIX+message) <= 500:
                item["next"] = original+PREFIX+message
            checked_items.append(dict(report=report["id"], action=item["id"], url=item["url"], state=state, message=message))
        report["sections"] = [s for s in report["sections"] if s["title"] != HEADING]
        if counts:
            from release_windows import TITLES
            index = next((i for i,s in enumerate(report["sections"]) if s["title"] in TITLES),len(report["sections"]))
            report["sections"].insert(index,section(HEADING, f"逐项检查 {sum(counts.values())} 条，正常 {counts['ok']}，跳转 {counts['redirect']}，"
                f"跨语种已核双向链接 {counts['alternate']}，其余待查 {counts['unknown']+counts['check']+counts['mismatch']}。页面可访问不代表已收录。"))
        if len(report["sections"]) > 20:
            raise ValueError("split report before enrichment")
    dump(folder/"page-review.json", dict(day=day, evidence=evidence, items=checked_items))
    for name, report in reports.items():
        if manifest["sha256"][name] != sha256(files[name].read_bytes()).hexdigest():
            raise ValueError("concurrent report update")
        dump(files[name], report)
        manifest["sha256"][name] = sha256(files[name].read_bytes()).hexdigest()
    dump(folder/"movement-batches.json", manifest)
    return len(targets), Counter(x["state"] for x in checked_items)

def link_windows(folder, review):
    # Keep each independent signal and the original publishing identity.
    if not review:
        return 0
    manifest = value(folder/"movement-batches.json")
    day = review["day"]
    if manifest["day"] != day:
        raise ValueError("wrong release batch")
    notes = {}
    for r in review["originalQueryWindows"] + review["followUpWindows"]:
        if r["status"] not in ("compared-final-window", "insufficient-query-sample"):
            continue
        scope = r["scope"]
        key = r["taskId"], scope["url"]
        if not all(key) or not proper(key[1]):
            continue
        note = (f"原发布词 {scope['originalKeyword']} · {scope['market']}，版本 {r['contentVersion'][7:19]}，"
                f"{r['releaseDay']} 上线后 {r['days']} 天。")
        if r["status"] == "compared-final-window":
            a,b = (r[name]["metrics"] for name in ("before","after"))
            note += (f"展示 {a['impressions']} → {b['impressions']}，点击 {a['clicks']} → {b['clicks']}，"
                     f"平均位置 {a['averagePosition']:.2f} → {b['averagePosition']:.2f}。")
        else:
            note += "未取得充分展示样本，增减留空。"
        token = (r["releaseDay"],r["days"],r["windowKey"])
        if key not in notes or token > notes[key][0]:
            notes[key] = token, note+"同页信号与原发布效果分别核算。"
    changed = set()
    marker = "【上线观察】"
    for i,name in enumerate(["daily"]+manifest["parts"]):
        if name != ("daily" if not i else "movements" if i==1 else f"movements-{i}"):
            raise ValueError("invalid report")
        path = folder/(name+".json")
        if sha256(path.read_bytes()).hexdigest() != manifest["sha256"][name]:
            raise ValueError("mixed report versions")
        data = value(path)
        if data["day"] != day:
            raise ValueError("wrong report")
        dirty = False
        for a in data["actions"]:
            key = a.get("taskId"),a.get("url")
            original = a["next"].split(marker,1)[0]
            new = original
            if key in notes and len(original+marker+notes[key][1]) <= 490:
                new += marker+notes[key][1]
                changed.add(key)
            if a["next"] != new:
                a["next"] = new
                dirty = True
        if dirty:
            dump(path,data)
            manifest["sha256"][name] = sha256(path.read_bytes()).hexdigest()
    dump(folder/"movement-batches.json",manifest)
    return len(changed)
