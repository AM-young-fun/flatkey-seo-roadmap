"""Track each published Flatkey source and its own language versions independently of keyword planning."""
import datetime as dt
import json
import subprocess
from analyze import SITE, ROOT, action, section, dump, proper, value, report, locale, digest
from flatkey_blog import blog_language, expected_languages

labels=dict(en="英语",es="西语",ja="日语",pt="葡语",zh="中文",de="德语",fr="法语",ru="俄语",id="印尼语",vi="越南语")

def code(language):
    return (language or "").split("-")[0].lower()

def live(url,language,proof):
    return (proper(url) and proof.get("url")==url and proof.get("status")==200
            and code(proof.get("lang"))==language and proof.get("canonical")==url
            and bool(proof.get("h1")) and proof.get("noindex") is False)

def reads(urls):
    if not urls:return {}
    data=subprocess.run(["node",str(ROOT/"read-locales.cjs")],input=json.dumps(sorted(set(urls))),
        capture_output=True,text=True,check=True)
    return json.loads(data.stdout)

def published(item):
    return dt.datetime.fromisoformat(item["publishedAt"].replace("Z","+00:00")).astimezone(dt.timezone.utc)

def version_info(entry):
    result=dict(url=entry["pageUrl"],version=entry["contentVersion"],id=entry["id"])
    if entry.get("cmsId"):result["cmsId"]=entry["cmsId"]
    return result

def family(pubs,tracked):
    rows={}
    translations=("translation","backfill_translation")
    children={p["pageUrl"] for p in pubs if p["kind"] in translations}
    ordered=sorted(pubs,key=published)
    updates={p["pageUrl"]:p for p in ordered if p["kind"]=="optimization" and p["pageUrl"] in children}
    for item in ordered:
        key=item["pageUrl"]
        if not proper(key) or code(item["language"]) not in labels:continue
        if item["kind"]=="optimization" and key in children:
            continue
        if item["kind"] not in ("source_blog","landing","optimization"):continue
        prior=rows.get(key)
        if prior and item["kind"]=="optimization" and prior.get("sourceVersion")==item.get("contentVersion") and item.get("contentVersion"):
            continue
        rows[key]=dict(url=key,language=item["language"],taskId=item["taskId"],
            sourceId=item["id"],sourceVersion=item.get("contentVersion"),publishedAt=item["publishedAt"],
            role="source",kind=item["kind"],versions={})
        if prior and item["kind"]=="optimization":
            rows[key]["previousSourceId"]=prior["sourceId"]
            rows[key]["previousVersions"]=prior["versions"]
        entries=[item]+[p for p in pubs if p["kind"] in translations
                         and p.get("sourcePublicationId")==item["id"] and p["taskId"]==item["taskId"]]
        for entry in sorted(entries,key=published):
            if not proper(entry["pageUrl"]):continue
            lang=code(entry["language"])
            if lang not in labels or locale(entry["pageUrl"])!=lang:continue
            if entry["kind"] in translations and (lang==code(item["language"]) or entry["pageUrl"]==key):continue
            correction=updates.get(entry["pageUrl"])
            if correction and published(correction)>published(entry):
                # A translation updated after a later source must not be credited to its predecessor.
                if (correction["taskId"]!=item["taskId"] or
                        (entry.get("cmsId") and correction.get("cmsId")!=entry["cmsId"])):
                    rows[key]["versions"].pop(lang,None)
                    continue
                entry=correction
            if entry["status"]!="verified" or not entry.get("contentVersion") or code(entry["language"])!=lang:
                rows[key]["versions"].pop(lang,None)
                continue
            rows[key]["versions"][lang]=version_info(entry)
    for addition in tracked:
        u=addition["url"]
        if not proper(u) or code(addition["language"])!=locale(u):raise ValueError("invalid source identity")
        row=rows.setdefault(u,dict(versions={}))
        row.update({k:v for k,v in addition.items() if v is not None and (k!="taskId" or not row.get(k))})
    return rows

def group_landings(rows,proof):
    # Never infer a family from a similar slug. Each localized receipt and both links must agree.
    for u in sorted(rows,key=lambda url:(locale(url)!="en",url)):
        main=rows.get(u)
        if not main or main.get("unavailableWeeks") or main.get("kind")!="landing" or not live(u,locale(u),proof.get(u,{})):continue
        if locale(u) not in main["versions"]:continue
        for lang,other in proof[u].get("alternates",{}).items():
            variant=rows.get(other)
            if not variant or variant.get("unavailableWeeks") or other==u or variant.get("kind")!="landing" or lang!=locale(other):continue
            if not live(other,lang,proof.get(other,{})) or proof[other].get("alternates",{}).get(locale(u))!=u:continue
            if set(variant["versions"])!={lang} or lang in main["versions"]:continue
            main["versions"].update(variant["versions"])
            main["sourceWeeks"]=sorted(set(main.get("sourceWeeks",[])+variant.get("sourceWeeks",[])))
            main.setdefault("variantTasks",{})[lang]=variant["taskId"]
            del rows[other]

def previous_pending(folder):
    # Only the most recent ledger is authoritative. Never resurrect a closed item
    # from an older ledger, or infer a storage week from the publish timestamp.
    files=folder.parent.glob("20??-??-??/locale-evidence.json")
    prior=max((p for p in files if p.parent.name<=folder.name),default=None)
    if not prior:return {}
    pending={}
    for url,row in value(prior)["rows"].items():
        if (not proper(url) or url!=row.get("url") or code(row.get("language"))!=locale(url)
                or not row.get("sourceId") or not row.get("taskId") or not row.get("publishedAt")
                or expected_languages(row,labels).issubset(row["versions"])):continue
        if not row.get("sourceWeeks"):
            # Before weekStart was saved on each receipt, use the original three
            # buckets for one ID-based reconciliation, never a guessed week.
            row["sourceWeeks"]=[b["weekStart"] for b in value(prior.parent/"plans.json")["buckets"]]
        pending[url]=row
    return pending

def read_weeks(keys):
    result=subprocess.run(["node",str(ROOT/"week-read.cjs"),"--locale-weeks",*sorted(keys)],
                          capture_output=True,text=True,check=True)
    return json.loads(result.stdout)

def reconcile(weekly,tracked,previous,fetch=read_weeks):
    current={b["weekStart"] for b in weekly["buckets"]}
    failed={b["weekStart"] for b in weekly["buckets"] if b.get("error") or b.get("missingPublications")}
    pubs={p["id"]:p for p in weekly["publications"]}
    weeks={w for r in previous.values() for w in r["sourceWeeks"]}-current
    variants={v["url"] for r in previous.values() for v in r["versions"].values()}-set(previous)
    extra=[]
    if weeks:
        failed.update(weeks)
        for bucket in fetch(weeks):
            key=bucket["weekStart"]
            if key not in weeks or bucket.get("error") or "publications" not in bucket:continue
            failed.discard(key)
            extra.extend(bucket["publications"])
    # Read only the old families that are still open, including newly backfilled
    # children. Other pages in an old week must not re-enter the production list.
    sources={p["id"] for p in [*pubs.values(),*extra] if (old:=previous.get(p["pageUrl"]))
             and (p["id"]==old["sourceId"] or published(p)>published(old))}
    for p in extra:
        if p["id"] in sources or p["pageUrl"] in variants or p.get("sourcePublicationId") in sources:
            pubs.setdefault(p["id"],p)
    rows=family(list(pubs.values()),tracked)
    for row in rows.values():
        ids=[row.get("sourceId")]+[v["id"] for v in row["versions"].values()]
        row["sourceWeeks"]=sorted({pubs[i]["weekStart"] for i in ids if i in pubs and pubs[i].get("weekStart")})
        if row.get("sourceId") and not row["sourceWeeks"]:
            row["sourceWeeks"]=sorted(set(current)|weeks)
    withdrawn=[]
    for u,old in previous.items():
        unavailable=sorted(set(old["sourceWeeks"])&failed)
        fresh=rows.get(u)
        if unavailable:
            if fresh and fresh.get("sourceId") and fresh["sourceId"]!=old["sourceId"] and published(fresh)>published(old):
                continue
            rows[u]=dict(old,unavailableWeeks=unavailable)
        elif not fresh or not fresh.get("sourceId"):
            # All original weeks answered but the publication has been withdrawn
            # or moved. Keep its identity for review without claiming delivery.
            withdrawn.append(dict(url=u,taskId=old["taskId"],sourceId=old["sourceId"],sourceVersion=old.get("sourceVersion")))
    return rows,withdrawn

def delivery_receipts(root):
    # These are post-release delivery readbacks. Ignore proposals, drafts and screenshots.
    for path in sorted(root.glob("flatkey5-*/**/delivery-readback.json")):
        try:
            item=value(path)
        except (OSError,ValueError):
            continue
        if isinstance(item,dict) and isinstance(item.get("publications"),list):
            yield str(path.relative_to(root)),item

def bind_deliveries(rows,pubs,receipts):
    """Only a full verified handoff for the exact source revision may carry older translations."""
    by_source={(r.get("taskId"),r.get("sourceVersion")):r for r in rows.values()
               if r.get("kind")=="optimization" and not r.get("unavailableWeeks")}
    if not by_source:return
    latest={}
    for pub in pubs:
        prev=latest.get(pub["pageUrl"])
        if not prev or published(pub)>published(prev):latest[pub["pageUrl"]]=pub
    for path,receipt in receipts:
        task=receipt.get("taskId")
        row=by_source.get((task,receipt.get("contentVersion")))
        if not row or not task or not receipt.get("runId") or not row.get("sourceVersion"):continue
        confirmed={}
        weeks=set(row["sourceWeeks"])
        for entry in receipt["publications"]:
            if not isinstance(entry,dict):break
            u=entry.get("pageUrl")
            if not proper(u):break
            lang=locale(u)
            current=latest.get(u)
            write=entry.get("automaticWrite") or {}
            check=entry.get("liveCheck") or {}
            version=entry.get("contentVersion")
            if (not current or lang in confirmed or not version or entry.get("taskId")!=task
                or entry.get("siteDomain")!="flatkey.ai" or entry.get("status")!="verified"
                or lang!=code(entry.get("language")) or entry.get("runId")!=receipt["runId"]
                or current.get("runId",receipt["runId"])!=receipt["runId"]
                or any(current.get(k)!=entry.get(k) for k in ("id","kind","taskId","sourcePublicationId",
                                                               "publishedAt","language","status","contentVersion"))
                or not write.get("sourceId") or write.get("contentVersion")!=version
                or current.get("cmsId",write["sourceId"])!=write["sourceId"]
                or check.get("httpStatus")!=200 or check.get("canonicalUrl")!=u
                or check.get("contentVersion")!=version or check.get("language")!=entry["language"]
                or check.get("contentMatched") is not True or check.get("linksChecked") is not True):break
            if current.get("weekStart"):weeks.add(current["weekStart"])
            confirmed[lang]=dict(version_info(entry),cmsId=write["sourceId"])
        else:
            required=expected_languages(row,labels)
            if (required and required.issubset(confirmed) and len({e["cmsId"] for e in confirmed.values()})==len(confirmed)
                and confirmed[locale(row["url"])]["id"]==row["sourceId"]
                and confirmed[locale(row["url"])]["url"]==row["url"]):
                row.update(versions=confirmed,deliveryReceipt=path,sourceWeeks=sorted(weeks))
                row.pop("previousVersions",None)

def classify(row,proof,pages):
    """Public visibility, absence of evidence and exact-version signoff are different facts."""
    u=row["url"]
    page=proof.get(u,{})
    links=page.get("alternates",{}) if live(u,locale(u),page) else {}
    states={}
    for lang in labels:
        version=row["versions"].get(lang)
        prior=row.get("previousVersions",{}).get(lang)
        candidate=version["url"] if version else (u if lang==locale(u) else links.get(lang))
        if not proper(candidate) or locale(candidate)!=lang:candidate=None
        probe=proof.get(candidate,{})
        if version:state="verified"
        elif candidate and probe.get("url")==candidate and probe.get("status") in (404,410):state="url_missing"
        elif prior:state="prior_version"
        elif candidate and live(candidate,lang,probe):state="public_only"
        elif candidate and candidate in pages:state="listed_only"
        else:state="unconfirmed"
        states[lang]=dict(state=state,url=candidate)
    return states

def audit(today):
    folder=ROOT/"data"/today
    weekly=value(folder/"plans.json")
    if weekly["runDate"]!=today or "publications" not in weekly:raise ValueError("refresh publication data with week-read.cjs")
    pages=value(folder/"sitemap.json")["urls"]
    expected={x.split("/")[-1].removesuffix(".xml") for x in value(folder/"sitemap.json")["counts"]}
    if set(labels)!=expected:raise ValueError("review changed language coverage")
    tracker=ROOT/"tracked-sources.json"
    rows,withdrawn=reconcile(weekly,value(tracker) if tracker.exists() else [],previous_pending(folder))
    if not rows and not withdrawn:raise ValueError("no verified sources")
    bind_deliveries(rows,weekly["publications"],delivery_receipts(ROOT.parent))
    planned={task["id"]:task for week in weekly.get("weeks",[]) for task in week.get("flatkeyTasks",[])}
    # Publication receipts already establish historical coverage. Probe sources with gaps.
    pending=[u for u,r in rows.items() if set(r["versions"])!=expected]
    proof=reads(pending)
    group_landings(rows,proof)
    pending=[u for u in pending if u in rows and set(rows[u]['versions'])!=expected]
    candidates={}
    for u in pending:
        if not live(u,code(rows[u]["language"]),proof[u]):continue
        # A public alternate is a technical check only. It cannot prove a translation's content version.
        refs=proof[u].get("alternates",{})
        for language in expected:
            if language in rows[u]["versions"]:continue
            v=refs.get(language)
            if proper(v) and locale(v)==language:
                candidates[u,language]=v
            elif language==code(rows[u]["language"]):
                candidates[u,language]=u
    proof.update(reads(set(candidates.values())-set(proof)))
    tasks=[]
    for u,row in rows.items():
        found={lang:v for (k,lang),v in candidates.items() if k==u and live(v,lang,proof[v])}
        present=set(found)|set(row["versions"])
        required=expected_languages(row,labels)
        missing=[k for k in labels if k in required and k not in present]
        row.update(publicChecks=found,missing=missing,inSitemap=u in pages,coverageLanguages=sorted(required))
        row["languages"]=classify(row,proof,pages)
        # Retain every observation, but never turn an excluded locale into a work order.
        found={k:v for k,v in found.items() if k in required}
        if not missing and not found:continue
        noProof="、".join(labels[c] for c in missing)
        if not live(u,code(row["language"]),proof.get(u,{})):
            note="源页的 HTTP、标题、语言或规范链接尚待确认，先核实际可用状态。"
        else:
            note=f"已有关联发布验收 {len(row['versions'])} 个语种，另有 {len(found)} 个语种可打开但要补回执。"
        if row.get("unavailableWeeks"):
            note="原发布周暂不可读，保留历史验收记录待复核。"+note
        if row.get("sourceId"):
            versions=sorted((k,v["id"],v["version"]) for k,v in row["versions"].items())
            note+=" 版本摘要 "+digest(row["sourceId"],row.get("sourceVersion"),versions)[:10]+"。"
        if missing:note+="缺少对应版本证据的语种为"+noProof+"。"
        if row.get("kind")=="optimization":
            linked=sum(proper(v) and locale(v)==lang for lang,v in proof.get(u,{}).get("alternates",{}).items() if lang in labels)
            note=f"原页有更新，检测到 {linked} 个语言链接。旧版回执不证明新版已同步。"+note
        for status,title in [("url_missing","原地址已返回 404 或 410"),
                             ("prior_version","仅有旧版验收"),("listed_only","仅有语言链接与站点地图")]:
            names=[labels[k] for k,rec in row["languages"].items() if k in required and rec["state"]==status]
            if names:note+=title+"的语种为"+"、".join(names)+"。"
        task=row.get("taskId")
        target=planned.get(row.get("targetTask"))
        if (not task and target and target.get("pageFollowUp") and target.get("status") not in ("cancelled","rejected")
                and target.get("pageUrl")==row.get("target") and proper(row.get("target"))
                and locale(row["target"])==code(target["language"])):
            task=target["id"]
            row["linkedTargetTask"]=task
            note+=" 已关联"+labels[locale(row["target"])]+"本地化原任务，其他语种各自核验。"
        label=proof.get(u,{}).get("h1") or u.replace(SITE,"")
        kind="热点 · 多语交付" if row["role"]=="hotspot" else "多语交付"
        step=("博客只核英、西、葡语的原词、当地搜索需求及原版本。保留其他语言，缺回执不自动补写或发布。"
              if blog_language(u) else "先核原 CMS 语言组和已发地址，避免重复译稿。沿源页逐语种补译、校验数字与示例、同语内链、规范链接和双端页面。按原权限送审并逐项回写。")
        tasks.append(action(kind,label,note,step,u,task,key=u))
    dump(folder/"locale-evidence.json",dict(checkedAt=dt.datetime.now(dt.timezone.utc).isoformat(),rows=rows,proof=proof,withdrawn=withdrawn))
    scoped=[r for r in rows.values() if r["coverageLanguages"]]
    done=sum(set(r["coverageLanguages"]).issubset(r["versions"]) for r in scoped)
    archived=sum(len(r["versions"]) for r in rows.values())
    updates=sum(r.get("kind")=="optimization" and not set(r["coverageLanguages"]).issubset(r["versions"]) for r in scoped)
    summary=f"{len(scoped)} 个范围内源页及更新页 · {done} 个回执齐全 · {len(tasks)} 个待核对"
    parts=[]
    for i in range(0,max(1,len(tasks)),60):
        part="locales"+("-"+str(1+i//60) if i else "")
        parts.append(part)
        title="多语言页面交付检查"+(f"（{i//60+1}/{(len(tasks)+59)//60}）" if len(tasks)>60 else "")
        from followup_evidence import with_review
        dump(folder/(part+".json"),with_review(folder,report(today,"-"+part,title,summary,
            "Flatkey · 当前工作周、跨周待核发布记录和专项复查地址",[
            section("交付范围","博客仅核英语、西语和葡语。其他页面继续核"+"、".join(labels.values())+"。历史页面与全部语言的监测记录保留。"),
            section("跨周复核",f"原发布周暂不可读 {sum(bool(r.get('unavailableWeeks')) for r in rows.values())} 项。另有 {len(withdrawn)} 项原发布已不在返回记录中，保留原编号待对账，不计为交付。"),
            section("待核范围",f"{updates} 个原页更新待对账，另有 {len(tasks)-updates} 个源页或专项页面待核。已有语言链接不等于译文与新版内容一致。未查到回执时先核原任务与 CMS，避免重复翻译。"),
            section("证据",f"已核到 {archived} 条原任务与版本回执。按源发布关联译稿，原页改版后单独复核同版同步。落地页仅按已验收的双向语言链接合并。公开地址检查仅核 HTTP、语言、标题、canonical 和索引指令。找不到证据时先复查 CMS，不直接判断译文不存在。")],tasks[i:i+60])))
    print(summary)
    print("rtk proxy node .local/seo-rank-loop/dashboard.cjs publish",*parts)

if __name__=="__main__":
    audit(dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date().isoformat())
