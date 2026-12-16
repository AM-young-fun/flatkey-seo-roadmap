"""Review original model and Astra deliveries. No credentials, publishing, or generation.

Run after the current workday's plans, sitemap and language audit. --website
points at a trusted, clean website checkout containing audit-model-examples.ts.
--online only reads public Flatkey URLs. --stage-reports writes local reports
for the separate internal dashboard uploader, never a production change.

An optional data/YYYY-MM-DD/asset-acceptance.json is supplied by the original
post-release QA. It must include release, checkedAt and pages[url] carrying the
same release, desktop, mobile, and the individual successful checks in accepted().
Model media also require the exact candidate commit and asset evidence digest.
The original QA must check the deployed version before and after the run.
"""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import subprocess

from analyze import SITE, ROOT, action, dump, locale, proper, report, safe, section, value

BJT = dt.timezone(dt.timedelta(hours=8))
TOOLS = ("api-cost-calculator", "video-timestamp-review", "persistent-request-builder")
HASH = re.compile(r"[a-f0-9]{64}")
SHA = re.compile(r"[a-f0-9]{40}")
LANGS = ("en", "es", "zh", "pt", "de", "fr", "ru", "ja", "vi", "id")


def history(folder, filename):
    for date in sorted(folder.parent.glob("20??-??-??"), reverse=True):
        path = date/filename
        if date.name <= folder.name and path.is_file():
            yield path


def latest(folder, filename):
    path = next(history(folder, filename), None)
    if not path:
        raise ValueError("缺少原始回执 "+filename)
    return value(path)


def local_audit(website):
    def git(*args):
        return subprocess.check_output(["git", *args], cwd=website, text=True).strip()

    def version():
        if git("status", "--porcelain", "--", "."):
            raise ValueError("待核素材工作树有未提交的变化")
        return git("rev-parse", "HEAD")

    commit = version()
    output = subprocess.check_output(["bun", "--no-env-file", "scripts/audit-model-examples.ts"],
                                     cwd=website, timeout=100, text=True)
    if commit != version():
        raise ValueError("核验期间版本发生变化")
    return commit, json.loads(output)


def fresh(timestamp, day):
    try:
        t = dt.datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
        return bool(t.tzinfo) and t.astimezone(BJT).date().isoformat() == day and t <= dt.datetime.now(BJT)
    except (AttributeError, ValueError):
        return False


def public_ok(row, url, day):
    return (proper(url) and row.get("url") == url and fresh(row.get("at"), day)
            and row.get("status") == 200 and row.get("canonical") == url
            and (row.get("lang") or "").split("-")[0] == locale(url)
            and bool((row.get("h1") or "").strip()) and row.get("noindex") is False)


def accepted(data, url, day, checks):
    release = data.get("release")
    page = data.get("pages", {}).get(url, {})
    return bool(SHA.fullmatch(release or "") and page.get("release") == release
                and fresh(data.get("checkedAt"), day)
                and all(page.get(k) is True for k in ("desktop", "mobile", *checks)))


def verified_media(row):
    evidence = row.get("evidence", [])
    if (row.get("ready") is not True or row.get("problems") != []
            or len(evidence) != 7 or row.get("independentLocalAssets") != 7):
        return False
    for field in ("assetHash", "posterHash", "promptHash"):
        hashes = {v.get(field) for v in evidence}
        if len(hashes) != 7 or not all(HASH.fullmatch(h or "") for h in hashes):
            return False
    scenes = {v.get("scene") for v in evidence}
    norm = lambda s: re.sub("[^a-z0-9]", "", (s or "").lower())
    return (len(scenes) == 7 and "playground" in scenes and all(scenes)
            and all(norm(v.get("generator")) == norm(row["model"]) for v in evidence))


def localized(base, lang):
    return SITE + ("" if lang == "en" else "/"+lang) + base[len(SITE):]


def model_url(row, sitemap):
    url = SITE+"/models/"+row["model"]
    return url if url in sitemap and proper(url) else None


def review_models(day, media, baseline, life, commit, sitemap, proof, qa):
    existing = {a["title"]: a for a in baseline["actions"]}
    records, tasks = [], []
    check = lambda url: public_ok(proof.get(url, {}), url, day)
    past = [r["url"] for r in life["production"]["publicSamples"] if r.get("redirect")]
    verified = (past and qa.get("lifecycleCommit") == life["commit"]
                and all(check(u) and accepted(qa, u, day, ("retainedDetail", "consoleConfirmed",
                          "unsupportedOnlyWhenUnavailable", "unknownNotBlocked")) for u in past))
    if not verified:
        history = next(a for a in baseline["actions"] if a["kind"] == "官网验收")
        statuses = "、".join(u.split("/")[-1]+" "+str(proof.get(u, {}).get("status") or "待核") for u in past)
        tasks.append(dict(history, reason="历史详情候选 "+life["commit"][:10]+"。原地址 "+statuses+"。未取得同版正式交互验收。",
                          next="原地址核双端详情，不跳回列表。控制台确认不可用才提示，未知状态不误报。"))
    for row in media["rows"]:
        model = row["model"]
        if not safe(model) or row["kind"] not in ("image", "video"):
            raise ValueError("invalid model")
        ready = verified_media(row)
        url = model_url(row, sitemap)
        urls = [localized(url, lang) for lang in LANGS] if url else []
        fingerprint = hashlib.sha256(json.dumps(row["evidence"], sort_keys=True).encode()).hexdigest()
        match = qa.get("models", {}).get(model, {})
        shipped = bool(ready and urls and match.get("sourceCommit") == commit
                       and match.get("mediaSha256") == fingerprint
                       and all(u in sitemap and check(u) and accepted(qa, u, day,
                               ("sevenScenes", "generatorVerified", "rights", "costEvidence", "renderedMedia"))
                               for u in urls))
        records.append(dict(model=model, localReady=ready, url=url, mediaSha256=fingerprint,
                            publishedVerified=shipped, problems=row.get("problems", [])))
        if shipped:
            continue
        kind = "模型示例 · "+("图像" if row["kind"] == "image" else "视频")
        old = existing.get(model, {})
        scope = ("已在站点地图找到原页，英语和西语各自通过基础校验 "
                 + str(sum(check(u) for u in urls[:2]))+"/2。") if url else "未匹配准确原页，先核目录及型号，暂不制作。"
        issues = {x.split(":")[-1] for x in row["problems"]}
        gaps = []
        if row["independentLocalAssets"] < 7:
            gaps.append("独立作品不足七个")
        if {"different-generator", "generator-not-confirmed", "wrong-model-or-scene"} & issues:
            gaps.append("生成型号或场景未对上")
        if any(x.startswith("duplicate-") for x in issues):
            gaps.append("素材或提示词重复")
        note = "本地七个作品已核，正式同版仍待验收" if ready else "、".join(gaps) or "本地生成依据待核"
        item = action(kind, model, scope+note+"。", "核对原型号、首屏主示例和六个独立场景，核授权、生成成本与各语种双端实测。不得复用其他型号的作品或擅自付费。",
                      url, old.get("taskId"), key=model)
        item["id"] = old.get("id", item["id"])
        tasks.append(item)
    ready = sum(r["localReady"] for r in records)
    done = sum(r["publishedVerified"] for r in records)
    listed = sum(bool(r["url"]) for r in records)
    return records, tasks, [
        section("历史模型详情", "同版双端已核实。" if verified else "需核实保留详情和控制台状态，目录移除不能单独作为不可用依据。"),
        section("素材与正式页", f"本地版本 {commit[:10]}。核查 {len(records)} 个历史或内置型号，其中 {listed} 个在英文站点地图有精确地址。"
                f"{ready} 个通过本地七例检查，{done} 个有同版十语正式验收。站点地图未匹配和控制台下架分开记录。")]


def review_astra(day, baseline, plans, sitemap, proof, qa):
    items, stats = [], dict(tools=0, blogs=0, public=0)
    for entry in baseline["actions"]:
        item = dict(entry)
        url = item.get("url")
        if not url:
            items.append(item)
            continue
        if not proper(url) or locale(url) not in ("en", "es"):
            raise ValueError("unexpected campaign URL")
        if url in [SITE+"/tools/astra/"+k for k in TOOLS]:
            urls = [localized(url, lang) for lang in LANGS]
            ok = [u for u in urls if public_ok(proof.get(u, {}), u, day)]
            stats["public"] += len(ok)
            complete = all(u in ok and u in sitemap and accepted(qa, u, day,
                           ("input", "boundary", "error", "copy", "export", "apiKey", "directory", "reciprocalLinks"))
                           for u in urls)
            statuses = "、".join(locale(u)+" "+str(proof.get(u, {}).get("status") or "待核") for u in urls[:2])
            item["reason"] = f"正式 {statuses}。十语原页通过基础校验 {len(ok)}/10，另核同版双端交互与互链。"
            if complete:
                stats["tools"] += 1
                item.update(kind="热点 · 已验收", reason="已核正式十语版本 "+qa["release"][:10]+"、交互及同语种互链。",
                            next="沿原工具和版本观察第 7、14、28 天搜索与转化。")
            else:
                item.update(kind="热点 · 工具验收", next="沿原工具任务核正式版本、十语原页、双端输入、边界、错误、复制、导出、API Key 与互链。未核上线前不增加入口。")
        elif "/blog/" in url:
            public = public_ok(proof.get(url, {}), url, day)
            matches = [p for p in plans.get("publications", []) if p.get("pageUrl") == url and p.get("taskId") == item["taskId"]]
            versions = {p["contentVersion"] for p in matches if p.get("status") == "verified" and p.get("contentVersion")
                        and len(matches) == 1}
            archived = plans.get("archivedVersions", {}).get(url, {})
            # Archive evidence survives the rolling three-week source window.
            # It proves prior delivery only, never an unverified newer revision.
            if not matches and archived.get("taskId") == item["taskId"] and archived.get("contentVersion"):
                prior = archived["contentVersion"]
                if qa.get("blogVersions", {}).get(url) == prior and accepted(qa, url, day, ("cmsVersion",)):
                    versions.add(prior)
            ok = public and len(versions) == 1
            stats["blogs"] += int(ok)
            item["kind"] = "热点 · 已验收" if ok else "热点 · 发布对账"
            item["reason"] = ("正式原页已通过基础校验。" if public else "正式原页待复核。")+("同一原任务已验收版本 "+next(iter(versions))[:19]+"。" if ok else "缺唯一的同页同任务验收版本，沿原回执对账。")
            item["next"] = "沿原版本复查 7、14、28 天搜索和转化。" if ok else "核原任务、原词及话题、CMS 与确切发布版本。禁止重复发稿。"
        items.append(item)
    return items, stats


def batches(day, name, suffix, title, summary, sections, tasks):
    count = max(1, (len(tasks)+59)//60)
    for i in range(count):
        tag = f"-part-{i+1}" if i else ""
        display = title+(f" · {i+1}/{count}" if count > 1 else "")
        yield name+tag, report(day, suffix+tag, display, summary, "Flatkey · 历史及在途原版复核", sections, tasks[60*i:60*i+60])


def read_public(urls, root):
    if not all(proper(u) and re.fullmatch(r"https://flatkey\.ai/(?:[a-z]{2}/)?(?:models|tools/astra|blog)/[\w./-]+", u)
               and ".." not in u for u in urls):
        raise ValueError("仅可复核 Flatkey 已确认的详情与工具原页")
    data = subprocess.run(["node", str(root/"read-locales.cjs")], text=True,
                          input=json.dumps(sorted(urls)), capture_output=True, check=True, timeout=600)
    return json.loads(data.stdout)


def run(root, day, website=None, online=False, stage=False):
    if online or stage:
        if (dt.datetime.now(BJT).date().isoformat() != day or
            subprocess.check_output(["node", str(root/"workday.cjs")], text=True).strip() != "RUN"):
            raise ValueError("未进入允许的工作日窗口")
    folder = root/"data"/day
    output = folder/"model-cycle"
    output.mkdir(exist_ok=True)
    # A passed lifecycle check has no outstanding action that day. Retain
    # the original identity if a later release breaks the route again.
    models = next((m for m in map(value, history(folder, "models.json"))
                   if any(a["kind"] == "官网验收" for a in m["actions"])), None)
    if models is None:
        raise ValueError("缺少历史模型原始任务标识")
    astra = latest(folder, "astra.json")
    life = latest(folder, "model-lifecycle/receipt.json")
    if website:
        commit, media = local_audit(website)
    else:
        commit = life["commit"]
        media = latest(folder, "model-lifecycle/media-audit.json")
        if stage:
            raise ValueError("正式报告要求重新运行素材检查")
    if not SHA.fullmatch(commit) or not media["rows"] or media["count"] != len(media["rows"]):
        raise ValueError("素材版本或覆盖范围无效")
    if len({r["model"] for r in media["rows"]}) != media["count"]:
        raise ValueError("重复的型号")
    data = value(folder/"sitemap.json")
    sitemap = set(data["urls"]) if fresh(data.get("readAt"), day) else set()
    plans = value(folder/"plans.json")
    if plans.get("asOf") != day or plans.get("runDate") != day or not fresh(plans.get("observedAt"), day):
        raise ValueError("请重新核对今日原任务")
    qa_path = folder/"asset-acceptance.json"
    qa = value(qa_path) if qa_path.is_file() else {}
    proof = {}
    previous = folder/"locale-evidence.json"
    if previous.is_file():
        proof.update(value(previous).get("proof", {}))
    for name in ("astra-en-es.json", "astra-pending-review.json"):
        if (folder/name).is_file():
            for row in value(folder/name):
                if row.get("domain") == "flatkey.ai" and fresh(row.get("at"), day):
                    proof[row["url"]] = row
    urls = {r["url"] for r in life["production"]["publicSamples"] if r.get("redirect")}
    for row in media["rows"]:
        url = model_url(row, sitemap)
        if url:
            langs = LANGS if verified_media(row) else LANGS[:2]
            urls.update(localized(url, lang) for lang in langs if localized(url, lang) in sitemap)
    for entry in astra["actions"]:
        url = entry.get("url")
        if url:
            urls.add(url)
            if url in [SITE+"/tools/astra/"+k for k in TOOLS]:
                urls.update(localized(url, lang) for lang in LANGS)
    saved = output/"evidence.json"
    if online:
        proof.update(read_public(urls, root))
    elif saved.is_file():
        proof.update(value(saved)["public"])
    proof = {u: proof[u] for u in sorted(urls) if u in proof and fresh(proof[u].get("at"), day)}
    archived = {}
    for path in history(folder, "model-cycle/evidence.json"):
        for url, row in value(path).get("blogVersions", {}).items():
            archived.setdefault(url, row)
        if archived:
            break
    plans["archivedVersions"] = archived
    for entry in astra["actions"]:
        url = entry.get("url")
        if not url or "/blog/" not in url:
            continue
        matches = [p for p in plans.get("publications", []) if p.get("pageUrl") == url and p.get("taskId") == entry["taskId"]]
        if matches:
            archived.pop(url, None)
            if len(matches) == 1 and matches[0].get("status") == "verified" and matches[0].get("contentVersion"):
                archived[url] = dict(taskId=entry["taskId"], contentVersion=matches[0]["contentVersion"], sourceDay=day)
    rows, tasks, sections = review_models(day, media, models, life, commit, sitemap, proof, qa)
    items, stats = review_astra(day, astra, plans, sitemap, proof, qa)
    ready = sum(r["localReady"] for r in rows)
    model_summary = f"{len(rows)} 个型号 · {ready} 个本地七例达标 · {len(rows)-ready} 个素材待核"
    astra_summary = f"{stats['blogs']} 篇原任务已验收且原页可访问 · {stats['tools']} 个工具有十语同版正式验收"
    reports = dict(batches(day, "models", "-models", "模型示例与历史详情复核", model_summary, sections, tasks))
    reports.update(batches(day, "astra", "-hotspot-astra", "GPT-6.3 Astra · 热点复核",
                     astra_summary, [section("真实交付", f"正式工具原页通过基础核验 {stats['public']}/{len(TOOLS)*len(LANGS)}。"
                     "另核线上同版双端交互。复用博客、研究与工具原任务，不自动发布或重发。")], items))
    dump(output/"evidence.json", dict(day=day, sourceCommit=commit, public=proof, rows=rows, astra=stats, blogVersions=archived,
                                     reports=list(reports), online=online))
    dump(output/"media.json", media)
    for key, result in reports.items():
        dump(output/(key+".json"), result)
    if stage:
        if not online or not proof or not sitemap or not all(proof.get(u, {}).get("status") for u in urls):
            raise ValueError("存在来源缺口，保留已存报告，核对 model-cycle/evidence.json 后重试")
        for key, result in reports.items():
            from followup_evidence import with_review
            dump(folder/(key+".json"), with_review(folder,result))
    print(model_summary, astra_summary)
    if stage:
        print("rtk proxy node .local/seo-rank-loop/dashboard.cjs publish", *reports)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--day", type=dt.date.fromisoformat, default=dt.datetime.now(BJT).date())
    parser.add_argument("--website", type=Path)
    parser.add_argument("--online", action="store_true")
    parser.add_argument("--stage-reports", action="store_true")
    args = parser.parse_args()
    run(args.root, args.day.isoformat(), args.website, args.online, args.stage_reports)
