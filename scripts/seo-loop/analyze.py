"""Build Flatkey's daily source ledger, follow-ups and next-week proposal.
Only local saved evidence is read. Publishing requires the separate receipt client.
"""
import argparse
import collections
import csv
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import unicodedata
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
SITE = "https://flatkey.ai"
MARKETS = dict(usa="US", esp="ES", bra="BR", jpn="JP", fra="FR", deu="DE", idn="ID",
               vnm="VN", sgp="SG", rus="RU", chn="CN")
LOCALE = dict(US="en", ES="es", BR="pt", JP="ja", FR="fr", DE="de", ID="id",
              VN="vi", SG="zh", RU="ru", CN="zh")
def compatible(word):
    # A conflicting script can exclude a candidate. Language still requires independent evidence.
    return all("LATIN" in unicodedata.name(c,"") for c in unicodedata.normalize("NFKC",word) if c.isalpha())
RISK = re.compile(r"@|https?://|(?:sk|pk)-[a-z0-9_-]{12,}|[a-z0-9_]{48,}|(?:\d[ .+-]?){11,}|[\x00-\x1f]",re.I)
def value(path):
    return json.loads(path.read_text())
def dump(path,obj):
    tmp=path.with_name(path.name+".new-"+str(os.getpid()))
    tmp.write_text(json.dumps(obj,ensure_ascii=False,sort_keys=True,indent=1)+"\n")
    tmp.chmod(0o600)
    tmp.replace(path)
def clean(word):
    return " ".join(unicodedata.normalize("NFKC",word).casefold().split())
def proper(url):
    if not isinstance(url,str) or not url.startswith(SITE+"/") or re.search(r"[\s\\?#]",url): return False
    return len(url)<470 and urlsplit(url).netloc=="flatkey.ai"
def locale(url):
    code=url.split("/")[3].lower()
    return code if code in LOCALE.values() else "en"
def safe(word):
    return isinstance(word,str) and 1<=len(word.strip())<=180 and not RISK.search(word)
def digest(*v):
    return hashlib.sha256(json.dumps(v,ensure_ascii=False).encode()).hexdigest()[:22]
def action(kind,title,reason,step,url=None,tid=None,key=None):
    return dict(id=digest(kind,key or [url or title,tid]),kind=kind,title=title[:490],
                reason=reason[:490],next=step[:490],url=url,taskId=tid)
def section(title,body):
    return dict(title=title,body=body[:995])
def report(date,suffix,title,summary,window,sections,actions):
    ids=[a["id"] for a in actions]
    if len(set(ids))!=len(ids):raise ValueError("duplicate actions")
    return dict(id="seo-loop-"+date.replace("-","")+suffix,day=date,title=title,summary=summary,
                window=window,sections=sections,actions=actions)
def group_metrics():
    return dict(impressions=0,weighted=0,clicks=0,seen=0)
def add(metrics,r):
    metrics["impressions"]+=r["impressions"]
    metrics["weighted"]+=r["impressions"]*r["position"]
    metrics["clicks"]+=r["clicks"]
    metrics["seen"]+=1
def metric(m,n):
    if not m or not m["impressions"]:return None
    return round(m["weighted"]/m["impressions"],2) if n=="position" else m[n]
def shift(d,n):
    return (dt.date.fromisoformat(d)+dt.timedelta(days=n)).isoformat()
def rows_csv(file,rows):
    if not rows:return
    with file.open("w",encoding="utf-8-sig",newline="") as f:
        w=csv.writer(f)
        w.writerow(rows[0].keys())
        for obj in rows:
            w.writerow(["'"+v if isinstance(v,str) and v.lstrip().startswith(("=","+","-","@")) else v for v in obj.values()])
    file.chmod(0o600)

def allowed(tag):
    return isinstance(tag,str) and bool(re.fullmatch(r"(?:en|es)(?:[-_](?:[A-Z]{2}|[0-9]{3}))?",tag,re.I))

def observed_language(tag):
    # An observation links an existing page only. Never widen older planning or paid scopes.
    return allowed(tag) or isinstance(tag,str) and tag.lower().replace("_","-") in ("pt","pt-br")


def planned(ts):
    return [t for t in ts if allowed(t.get("language")) and compatible(t.get("keyword") or "")]

def execution_tasks(week):
    """Use original membership only for pre-cutover reports and evidence."""
    if week.get("start","") < "2026-12-18":
        return planned(week.get("flatkeyTasks", []))
    plan = week.get("flatkeyPlan") or {}
    if week.get("status") != "completed" or plan.get("policy") not in ("locale-workdays-v1","flatkey-editorial-v2") or plan.get("releaseAllowed") is not False:
        return []
    assigned = {(i["taskId"],i.get("date"),i["kind"]) for i in plan.get("items", [])
                if i.get("date") in plan.get("dates", []) and not i.get("reason")}
    rows = [t for t in week.get("scheduledFlatkeyTasks", []) if t.get("releaseAllowed") is False and
            (t["id"],t.get("executionDate"),t.get("executionKind")) in assigned]
    if len(rows) != len(assigned) or len({t["id"] for t in rows}) != len(rows):
        return []
    return sorted(rows, key=lambda t:(t["executionDate"],t["id"]))

def execution_label(week):
    if week.get("start","") >= "2026-12-18" and (not week.get("flatkeyPlan") or week.get("status") != "completed"):
        return "排期待核"
    return str(len(execution_tasks(week))+len(week.get("editorialOrders", [])))+" 项"

def repeated_window(root,gsc):
    # One report per run day, but a repeated GSC cutoff is not a fresh measurement.
    for file in sorted(root.parent.glob("20??-??-??/gsc.json"), reverse=True):
        if file.parent.name >= root.name or not (file.parent/"daily.json").is_file():
            continue
        prior=value(file)
        if prior.get("property")==gsc["property"] and not prior.get("gaps"):
            return file.parent.name if prior.get("end","")>=gsc["end"] else None
    return None


def click_evidence(before,after,gsc,reused=None):
    expected=[shift(gsc["end"],i) for i in range(-13,1)]
    left,right=expected[:7],expected[7:]
    missing=[d for src,days in ((before,left),(after,right)) for d in days if d not in src["dates"]]
    problems=[]
    if reused:problems.append(f"与 {reused} 回执相比，定稿截止日未推进")
    if gsc["days"][-14:]!=expected or gsc["gaps"]:problems.append("定稿区间缺日或重复")
    if missing:problems.append("同市场、原词和网址在 "+"、".join(missing)+" 缺行")
    evidence=(f"GSC Web 洛杉矶 {left[0]} 至 {left[-1]} 与 {right[0]} 至 {right[-1]}，"
              f"有记录 {7-sum(d in missing for d in left)}/7 与 {7-sum(d in missing for d in right)}/7 天。"
              f"已返回行合计点击 {before['clicks']} → {after['clicks']}，展示 {before['impressions']} → {after['impressions']}。")
    if problems:
        direction="下滑" if before["clicks"]>after["clicks"] else "增长"
        return (f"待核，不能判定真实{direction}。"+"，".join(problems)+"。"+evidence,
                "按原词、原市场及原页核验定稿日期、缺行与页面总量。缺行不补零，待证据齐全再判断原因，暂不改稿或加推。")
    return (evidence, "先拆解展示、点击率、需求、页面版本及注册。复用原任务，证据充分时送审加推或改进。")


class GscGap(ValueError):
    pass


def sources(base,day):
    root=base/"data"/day
    gsc=value(root/"gsc.json")
    days=gsc["days"]
    expected=[shift(gsc["end"],n) for n in range(-27,1)]
    if (gsc["gaps"] or days!=expected or gsc["end"]>gsc["cutoff"] or
            gsc["start"]!=expected[0] or gsc["property"]!="sc-domain:flatkey.ai"):
        missing=sorted((set(expected)-set(days))|set(gsc["gaps"]))
        raise GscGap("定稿日期重复、缺失或来源范围不匹配。缺日 "+("、".join(missing) or "待核"))
    pages=set(value(root/"sitemap.json")["urls"])
    cat=value(root/"catalog.json")
    # Preserve historical pages and observed market, not inferred historic language.
    original,rank,verified,known={}, {},set(),set()
    for t in cat["targets"]:
        c=t["country"]
        if t["site"]!="flatkey.ai" or not c or not safe(t["keyword"]):continue
        if not observed_language(t.get("language")) or not compatible(t["keyword"]) or t.get("languageStatus")=="mismatch":continue
        if t.get("wordLanguage") and (not observed_language(t["wordLanguage"]) or t["wordLanguage"][:2].lower()!=t["language"][:2].lower()):continue
        key=(c,clean(t["keyword"]))
        original[key]=t["keyword"]
        if t["pageState"]=="published":
            verified.update(u for u in t["publishedUrls"] if proper(u))
            known.update([(c,key[1],u) for u in t["publishedUrls"] if proper(u)])
        if t["rankSource"]=="serp" and t["captureState"]=="ranked" and t["checkedAt"] and proper(t["rankUrl"]) and isinstance(t["rank"],int) and 1<=t["rank"]<=100:
            old=rank.get(key)
            if not old or (t["checkedAt"],-t["rank"])>(old["checkedAt"],-old["rank"]):
                rank[key]=t
    metrics=collections.defaultdict(group_metrics)
    previous=collections.defaultdict(group_metrics)
    current=collections.defaultdict(group_metrics)
    excluded=collections.Counter()
    for date in days:
        source=base/"gsc-final"/(date+".json")
        if not source.is_file():raise GscGap(date+" 缺少定稿日回执")
        gs=value(source)
        if not (gs["complete"] and gs["date"]==date and gs.get("startDate")==gs.get("endDate")==date
                and gs["dimensions"]==["country","page","query"] and
                gs["dataState"]=="final" and gs["type"]=="web" and gs["aggregationType"]=="byPage"
                and gs["property"]=="sc-domain:flatkey.ai"):raise GscGap(date+" 统计日或来源口径不匹配")
        seen=set()
        for r in gs["rows"]:
            raw=tuple(r["keys"])
            if raw in seen:raise GscGap(date+" 原始查询重复")
            seen.add(raw)
            iso,url,word=raw
            market=MARKETS.get(iso.lower())
            if not market or not proper(url) or not safe(word) or not observed_language(locale(url)) or not compatible(word):excluded["other"]+=1;continue
            k=(market,clean(word),url)
            if url not in pages and url not in verified and rank.get(k[:2],{}).get("rankUrl")!=url:
                excluded["unknownPage"]+=1;continue
            if locale(url)!=LOCALE[market] and k not in known and rank.get(k[:2],{}).get("rankUrl")!=url:
                excluded["otherLocale"]+=1;continue
            original.setdefault(k[:2],word)
            add(metrics[k],r)
            if date in days[-14:]:
                bucket=current[k] if date in days[-7:] else previous[k]
                add(bucket,r)
                bucket.setdefault("dates",set()).add(date)
    return gsc,pages,rank,known,original,metrics,previous,current,excluded,cat

def link_verified_pages(actions, plans, final_day):
    """Link a verified page revision without inventing a query or granting a new slot."""
    from zoneinfo import ZoneInfo
    by_url = collections.defaultdict(list)
    open_pages = {t.get("pageUrl") for week in plans.get("weeks", []) for t in week.get("flatkeyTasks", [])
                  if t.get("status") not in ("verified", "cancelled", "rejected")}
    for row in plans.get("publications", []):
        url = row.get("pageUrl")
        if (row.get("siteDomain") != "flatkey.ai" or not proper(url) or url in open_pages
                or row.get("kind") in ("translation", "backfill_translation")
                or row.get("status") not in ("verified", "published")):
            continue
        by_url[url].append(row)
    for item in actions:
        if item.get("taskId") or not item.get("url"):
            continue
        rows = by_url.get(item["url"], [])
        if len(rows) != 1:
            continue
        pub = rows[0]
        market = pub.get("country")
        lang = pub.get("language")
        if (market not in ("US","ES","BR") or not item["title"].endswith(" · "+market)
                or not observed_language(lang) or lang[:2].lower() != LOCALE[market] or locale(item["url"]) != LOCALE[market]
                or pub["status"] != "verified" or not pub.get("contentVersion") or not pub.get("taskId")
                or not pub.get("publishedAt")):
            continue
        stamp = dt.datetime.fromisoformat(pub["publishedAt"].replace("Z","+00:00"))
        if stamp.tzinfo is None or stamp.astimezone(dt.timezone(dt.timedelta(hours=8))).date().isoformat() > plans["asOf"]:
            continue
        day = stamp.astimezone(ZoneInfo("America/Los_Angeles")).date().isoformat()
        note = f"原页于洛杉矶 {day} 更新。"
        if clean(item["title"][:-5]) != clean(pub.get("keyword") or ""):
            note += "仅关联同页制作单，保留各自原词。"
        if final_day < shift(day,7):
            note += f"首个完整七天截至 {shift(day,7)}，待定稿后复核，当前变化不能归因于改版。"
        item["taskId"] = pub["taskId"]
        item["next"] = (note + item["next"])[:490]


def generate(base,day):
    root=base/"data"/day
    try:
        gsc,pages,rank,known,words,metrics,before,now,skips,cat=sources(base,day)
    except GscGap as error:
        # Do not replace the last good report or its workflow identifiers with partial totals.
        reason="待核，不能判定真实下滑或增长。"+str(error)
        dump(root/"daily-evidence-gap.json",dict(day=day,status="unverified",reason=reason))
        raise GscGap(reason) from error
    reused=repeated_window(root,gsc)
    plans=value(root/"plans.json")
    if plans["asOf"]!=day or plans["runDate"]!=day:raise ValueError("wrong plan date")
    week,nxt=plans["weeks"]
    tasks=collections.defaultdict(list)
    for period in [week,nxt]:
        for t in execution_tasks(period):
            tasks[t["pageUrl"]].append(t)
    def link(url):
        pool={t["id"] for t in tasks[url] if t["status"] not in ("verified","cancelled","rejected")}
        return next(iter(pool)) if len(pool)==1 else None
    old={}
    # Never treat a new observation date as a new organic rank measurement.
    for directory in sorted((base/"data").glob("20??-??-??"), reverse=True):
        if directory.name>=day or not (directory/"rank-history.json").exists():continue
        for rec in value(directory/"rank-history.json"):
            if rec["market"] in {"US","ES","BR"}:
                old[rec["market"],clean(rec["keyword"])]=rec
        break
    table=[]
    rankKeys={(c,q,t["rankUrl"]) for (c,q),t in rank.items()}
    for k in rankKeys | metrics.keys():
        c,q,url=k
        r=rank.get((c,q)) if k in rankKeys else None
        m=metrics.get(k)
        prev=old.get((c,q))
        prior=(prev["rank"] if prev["checkedAt"]<r["checkedAt"] else prev["prior"]) if r and prev and prev["url"] == url and prev["checkedAt"] <= r["checkedAt"] else None
        source=("SERP + GSC" if m else "SERP") if r else "GSC"
        table.append(dict(keyword=words[c,q],market=c,url=url,rank=r["rank"] if r else None,
                          impressions=metric(m,"impressions"),clicks=metric(m,"clicks"),position=metric(m,"position"),
                          source=source,checkedAt=r["checkedAt"] if r else None,prior=prior))
    ordered=lambda row:(row["rank"] or 200,-(row["clicks"] or 0),-(row["impressions"] or 0),row["market"],row["keyword"],row["url"])
    table.sort(key=ordered)
    live=[t for t in table if t["rank"] is not None]
    organic={(r["market"],clean(r["keyword"])):r for r in live}
    hold=[r for k,r in old.items() if k not in organic]
    lookup={(r["market"],clean(r["keyword"]),r["url"]):r for r in table}
    for r in hold:
        k=r["market"],clean(r["keyword"]),r["url"]
        row=lookup.get(k)
        if not row:
            row=dict(r,impressions=None,clicks=None,position=None)
            table.append(row)
        row.update(rank=None,prior=r["rank"],source="历史待核",checkedAt=r["checkedAt"])
    table.sort(key=lambda r:(0 if r["rank"] else 1 if r["source"]=="历史待核" else 2,ordered(r)))
    dump(root/"rank-history.json",live+hold)
    dump(root/"observations.json",table)
    rows_csv(root/"observations.csv",table)
    discoveries=[r for r in table if r["source"]=="GSC" and (r["market"],clean(r["keyword"])) not in rank]
    fresh=[r for r in discoveries if r["clicks"] or r["impressions"]>=10]
    missing=[r for r in live if r["url"] not in pages or locale(r["url"])!=LOCALE.get(r["market"])]
    changed=[r for r in live if r["prior"] is not None and r["rank"]-r["prior"]>=5]
    grouped=collections.defaultdict(list)
    for r in live:grouped[r["market"],r["url"]].append(r)
    issues=[]
    for r in (missing+changed)[:10]:
        c,url=r["market"],r["url"]
        if any(a["url"]==url for a in issues):continue
        omitted=r in missing
        repeated=old.get((c,clean(r["keyword"])),{}).get("checkedAt")==r["checkedAt"]
        if not omitted and repeated:
            issues.append(action("排名下降",r["keyword"]+" · "+c,
                "待核，不能判定真实下滑。重复使用上期自然实查，未取得独立新名次。",
                "保留原任务及上期判断。等原期次新回执，不额外发起查词。",url,link(url)))
            continue
        issues.append(action("技术检查" if omitted else "排名下降",r["keyword"]+" · "+c,
            (f"原词实查第 {r['rank']} 名，实际命中其他语言页。核对目标市场承接页，保留历史命中地址。" if locale(url)!=LOCALE.get(c) else f"实查第 {r['rank']} 名，实际命中页未出现在本次网站地图。" if omitted else f"原词从第 {r['prior']} 名移至第 {r['rank']} 名。"),
            "核对原地址、真实可用性、跳转及收录。模型列表隐藏与控制台支持分开核验。" if omitted else "核对同市场排名页、内容版本和竞争页，沿原任务验证原因。",url,link(url)))
    for (target_market,url),terms in sorted(grouped.items(),key=lambda x:(-len(x[1]),x[0])):
        shortlist=[r for r in terms if 11<=r["rank"]<=20]
        if not shortlist or locale(url)!=LOCALE.get(target_market) or url not in pages or any(a["url"]==url for a in issues):continue
        r=shortlist[0]
        issues.append(action("冲击前十",r["keyword"]+" · "+r["market"],
            f"同页 {len(terms)} 个排名词，其中 {len(shortlist)} 个在第 11–20 名。原词第 {r['rank']} 名。",
            "对照同市场前十并读前五页，先保护已排名段落，再验证一个内容缺口及一条同语内链。第 7、14、28 天复查同页词。",url,link(url)))
        if len(issues)>=16:break
    opportunities=[]
    for k in sorted(now):
        b=before.get(k);a=now[k]
        if not b:continue
        delta=a["clicks"]-b["clicks"]
        if abs(delta)>=3 and a["impressions"]+b["impressions"]>=15:
            opportunities.append((abs(delta),k,"增长加推" if delta>0 else "点击下滑",
                *click_evidence(b,a,gsc,reused)))
    for k,m in sorted(metrics.items()):
        if m["impressions"]>=100 and not m["clicks"] and metric(m,"position")<=20:
            opportunities.append((m["impressions"]/100,k,"点击率",f"28 天同市场原词 {m['impressions']} 次展示，0 点击，平均位置 {metric(m,'position')}。",
                                  "核实当地搜索意图和结果样式，检查原页标题、摘要和首屏。保留修改前基线。"))
    for _,k,kind,reason,step in sorted(opportunities,key=lambda i:(-i[0],i[1])):
        c,q,url=k
        if url not in pages or any(a["url"]==url for a in issues):continue
        issues.append(action(kind,words[c,q]+" · "+c,reason,step,url,link(url)))
        if len(issues)>=32:break
    for r in fresh:
        if r["url"] not in pages or any(a["url"]==r["url"] for a in issues):continue
        issues.append(action("搜索发现",r["keyword"]+" · "+r["market"],
          f"28 天实际命中原页，{r['impressions']} 次展示、{r['clicks']} 次点击。无对应自然名次证据。",
          "确认原词语种和页面意图，查重后优先补已有页。保留免费观察，不能自动新增收费查词。",r["url"],link(r["url"])))
        if sum(a["kind"]=="搜索发现" for a in issues)>=5:break
    if plans["status"]!="completed":
        issues.insert(0,action("数据缺口","工作周读回不完整","部分任务未能取得正式回执。","核周五与下一周一两个存储周，保留原日程。"))
    window=f"GSC Web · 洛杉矶 {gsc['start']} 至 {gsc['end']} · 定稿"
    if gsc["end"]<gsc["cutoff"]:
        window+=f" · 至 {gsc['cutoff']} 尚有延迟"
    screened=[r for r in table if not r["rank"]]
    # Include all natural hits first. Remaining space is a ranked sample of free observations.
    visible=[]
    size=0
    for row in (live+screened)[:20000]:
        size+=len(json.dumps(row,separators=(',',':'),ensure_ascii=False).encode())+1
        if size>3500000:break
        visible.append(row)
    count=lambda test:sum(test(r) for r in live)
    entry=report(day,"","关键词与已建页巡检",f"{len(live)} 个实查排名词 · {len(set(r['url'] for r in live))} 个排名网址 · {len(issues)} 项跟进",window,[
        section("英语、西语和葡语排名",f"美国、西班牙和巴西共 {count(lambda r:r['market'] in ('US','ES','BR'))} 个实查排名词。全部市场前十 {count(lambda r:r['rank']<=10)} 个，第 11–20 名 {count(lambda r:11<=r['rank']<=20)} 个。{len(hold)} 个历史词本期缺回执，保留追踪，缺行不作跌出。"),
        section("按词与页面核对",f"网站地图 {len(pages)} 个网址。GSC 有 {len(metrics)} 组主市场、查询和页面记录，其中 {sum(r['source']=='SERP + GSC' for r in live)} 组与自然排名的词、市场、实际页面一致。{len(fresh)} 组仅有 GSC 且有点击或至少 10 次展示，先查意图。"),
        section("观察范围",f"当前列表展示 {len(visible)} / {len(table)} 组，先列自然名次，再按点击和展示列 GSC 观察。已保留完整本地明细。URL 含参数、未核实网页及跨语种非目标记录不作为新增任务。GSC 未返回的查询不计零，页面总量另查。"),
        section("工作周",f"本周 {week['start']} 至 {week['end']}，Flatkey 可执行 {execution_label(week)}，下周 {execution_label(nxt)}。同一网址先查在途任务，系统不会修改已确认排期。")
    ],issues)
    link_verified_pages(issues,plans,gsc["end"])
    entry["rankings"]=visible
    dump(root/"daily.json",entry)
    stats=dict(day=day,ranked=len(live),organicUrls=len({r['url'] for r in live}),matching=sum(r["source"]=="SERP + GSC" for r in live),signals=len(metrics),gscOnly=len(discoveries),screened=len(fresh),visible=len(visible),total=len(table),newActions=len(issues),kinds=dict(collections.Counter(a['kind'] for a in issues)),absent=len(hold),excluded=dict(skips))
    dump(root/"summary.json",stats)
    gap=root/"daily-evidence-gap.json"
    if gap.exists():
        dump(gap,dict(value(gap),status="resolved",verifiedThrough=gsc["end"]))
    return stats

def weekly_review(root,start):
    """The next Friday's shortlist belongs only to this Friday–Thursday planning cycle."""
    day=root.name
    if dt.date.fromisoformat(start).weekday()!=4 or not shift(start,-7)<=day<start:
        return None
    for offset in range(7):
        date=shift(day,-offset)
        if date<shift(start,-7):break
        path=root.parent/date/"weekly-candidates.json"
        if not path.is_file():continue
        review=value(path)
        if review.get("start")!=start:continue
        if not isinstance(review.get("actions"),list):raise ValueError("invalid weekly shortlist")
        # Even an empty review supersedes all earlier suggestions for that week.
        return date,review["actions"]
    return None

def write_weekly(root,result):
    items=result["actions"]
    if len({item["id"] for item in items})!=len(items):
        raise ValueError("duplicate weekly action")
    total=max(1,(len(items)+59)//60)
    parts=[]
    for index in range(total):
        suffix="-part-"+str(index+1) if index else ""
        name="weekly"+suffix
        title=result["title"]+(f" · {index+1}/{total}" if total>1 else "")
        dump(root/(name+".json"),dict(result,id=result["id"]+suffix,title=title,
                                      actions=items[index*60:index*60+60]))
        parts.append(name)
    # Use the exact batch, never glob stale files left by an earlier, larger run.
    dump(root/"weekly-batches.json",dict(day=result["day"],parts=parts))
    return parts

def bundle(base,day):
    root=base/"data"/day
    entry=value(root/"daily.json")
    plan=value(root/"plans.json")
    week=plan["weeks"][1]
    tasks=execution_tasks(week)
    active=[t for t in tasks if t["status"] not in ("verified","rejected","cancelled")]
    groups=collections.defaultdict(list)
    for t in tasks:groups[t.get("executionDate") or t["dueDate"]].append(t)
    deliveries=[t for t in week["flatkeyTasks"] if t.get("kind")!="blog" and t.get("pageType")!="blog" and "/blog/" not in (t.get("pageUrl") or "") and t.get("pageFollowUp") and not allowed(t.get("language")) and t["status"] not in ("verified","rejected","cancelled")]
    activeLanguages=collections.Counter((t["language"] or "").split("-")[0] for t in active if t.get("executionKind")!="tool")
    tools=sum(t.get("executionKind")=="tool" for t in active)
    secs=[section("执行范围",f"下周待跟进 {len(active)} 项。英语稿 {activeLanguages['en']} 篇，西语稿 {activeLanguages['es']} 篇，葡语稿 {activeLanguages['pt']} 篇，新工具 {tools} 个。另有非博客多语交付 {len(deliveries)} 项。"),
          section("原计划与交付",f"{week['planId'] or '下一周暂缺原排期'} · 版本 {week['version']} · 读回 {week['status']}。Flatkey 可执行 {execution_label(week)}。保留原定日期，博客只制作和审核。")]
    if week.get("start","")>="2026-12-18" and (not week.get("flatkeyPlan") or week.get("status")!="completed"):
        secs[0]=section("执行范围","执行表待核。保留原计划，暂不分配名额。")
    for d,ts in sorted(groups.items(),key=lambda a:a[0] or ''):
        secs.append(section((d or "待核日期")+f" · {len(ts)} 项","、".join(t["keyword"] or t["title"] for t in ts if t["status"]!="verified") or "本日事项已验收。"))
    candidates=[a for a in entry["actions"] if not a["taskId"]]
    secs.append(section("新增建议",f"{len(candidates)} 个方向尚未匹配唯一原单。先查原页、待审和预留意图。研究通过后再分配确认可用的名额，热点与加推共用每日名额。"))
    actions=[action("周计划审核","核定下周安排与增量研究",f"原计划待跟进 {len(active)} 项，增量线索 {len(candidates)} 项。","对照正式排期与周四复盘，确认应沿原任务补证的页面、热点及需调整的事项。选择跟进不会自动发布或改期。",key=week["start"])]
    for t in active:
        actions.append(action("原排期",t["title"],f"{t.get('executionDate') or t['dueDate']} · 原定 {t['dueDate']} · {t['country']} · 页面 {t['language']} · 原词语言 {t.get('wordLanguage') or '待核'} · {t['status']} · {t['keyword'] or '待核原词'}",
           '沿原任务核搜索意图、模板、内链和转化路径。上线后把确切版本和 7 / 14 / 28 天效果回填原单。',t['pageUrl'] if proper(t['pageUrl']) else None,t['id']))
    for t in deliveries:
        actions.append(action("多语交付",t["title"],f"{t['dueDate']} · {t['language']} · 保留原本地化工作",
            "沿原页核译文与原任务、真实交互、规范网址及双端页面。通过后沿原审批交付，不新增关键词名额。",t["pageUrl"] if proper(t["pageUrl"]) else None,t["id"]))
    result=report(day,"-weekly","下周排期与增长建议",f"Flatkey {execution_label(week)} · 非博客多语交付 {len(deliveries)} 项",
                  f"北京 {week['start']} 至 {week['end']} · 周五至周四",secs,actions)
    # Keep the current week's manually reviewed shortlist when the timetable refreshes.
    review=weekly_review(root,week["start"])
    if review is not None:
        reviewed,shortlist=review
        existing={clean(t["keyword"]) for t in [*tasks,*week.get("flatkeyTasks",[])] if t.get("keyword")}
        addresses={a["url"] for a in entry["actions"] if a.get("url")}
        extras=[item for item in shortlist if proper(item.get("url"))
                and allowed(locale(item["url"])) and compatible(item["title"])
                and clean(item["title"]) not in existing and item["url"] not in addresses]
        result["sections"].append(section("候选研究与正式排期",f"{reviewed} 复核的清单与当期周计划内原词及巡检跟进网址去重后，另有 {len(extras)} 个原页研究方向。均未占用交付名额，先核同市场前十和已上线版本。"))
        result["actions"].extend(extras)
    write_weekly(root,result)
    # Model examples and Astra releases require the independent asset_review.py checks.

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--day",default=dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date().isoformat())
    parser.add_argument("--root",type=Path,default=ROOT)
    parser.add_argument("--review-pages",action="store_true",help="Check official landing pages and reciprocal language links")
    args=parser.parse_args()
    dt.date.fromisoformat(args.day)
    print(json.dumps(generate(args.root,args.day),ensure_ascii=False))
    target=args.root/"data"/args.day
    if args.review_pages:
        import subprocess
        if args.root.resolve()!=ROOT.resolve() or args.day!=dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date().isoformat():
            raise ValueError("live page and traffic review is limited to today's run directory")
        if subprocess.run(["node",str(ROOT/"traffic-check.cjs")],check=False).returncode:
            print("流量复核未完成，保留原始缺口。")
    from traffic_review import enrich as traffic_review
    traffic_review(target,args.day)
    bundle(args.root,args.day)
    from movements import generate as generate_movements
    generate_movements(args.root, args.day)
    from release_windows import enrich as release_review
    review=release_review(args.root, args.day, target)
    if review and args.review_pages and review["pendingRequests"]:
        code=subprocess.run(["node",str(ROOT/"release-collect.cjs")],check=False).returncode
        review=release_review(args.root,args.day,target)
        if code:
            print("精确窗口回执尚未齐全，按实际缺口回写。")
    if review:
        from movements import add_release_signals
        snapshot=value(target/"movement-evidence.json")
        if add_release_signals(snapshot["releases"],review,args.day,snapshot["end"]):
            generate_movements(args.root,args.day,review=review)
            review=release_review(args.root,args.day,target)
        print("原发布复查",review["summary"])
    if args.review_pages:
        from page_review import enrich
        print("检查官网原页",enrich(args.root/"data"/args.day,args.day))
    if review:
        from page_review import link_windows
        print("原任务回填",link_windows(target,review))
    print("rtk proxy node .local/seo-rank-loop/dashboard.cjs publish daily")
