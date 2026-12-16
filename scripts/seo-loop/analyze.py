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

def planned(ts):
    return [t for t in ts if allowed(t.get("language")) and compatible(t.get("keyword") or "")]

def sources(base,day):
    root=base/"data"/day
    gsc=value(root/"gsc.json")
    days=gsc["days"]
    if gsc["gaps"] or days!=[shift(gsc["end"],n) for n in range(-27,1)] or gsc["end"]>gsc["cutoff"]:
        raise ValueError("GSC final coverage missing. Reuse prior results and report the gap.")
    pages=set(value(root/"sitemap.json")["urls"])
    cat=value(root/"catalog.json")
    # Preserve historical pages and observed market, not inferred historic language.
    original,rank,verified,known={}, {},set(),set()
    for t in cat["targets"]:
        c=t["country"]
        if t["site"]!="flatkey.ai" or not c or not safe(t["keyword"]):continue
        if not allowed(t.get("language")) or not compatible(t["keyword"]) or t.get("languageStatus")=="mismatch":continue
        if t.get("wordLanguage") and (not allowed(t["wordLanguage"]) or t["wordLanguage"][:2].lower()!=t["language"][:2].lower()):continue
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
        gs=value(base/"gsc-final"/(date+".json"))
        if not (gs["complete"] and gs["date"]==date and gs["dimensions"]==["country","page","query"] and
                gs["dataState"]=="final" and gs["type"]=="web" and gs["aggregationType"]=="byPage"
                and gs["property"]=="sc-domain:flatkey.ai"):raise ValueError("Incompatible GSC data")
        for r in gs["rows"]:
            iso,url,word=r["keys"]
            market=MARKETS.get(iso.lower())
            if not market or not proper(url) or not safe(word) or not allowed(locale(url)) or not compatible(word):excluded["other"]+=1;continue
            k=(market,clean(word),url)
            if url not in pages and url not in verified and rank.get(k[:2],{}).get("rankUrl")!=url:
                excluded["unknownPage"]+=1;continue
            if locale(url)!=LOCALE[market] and k not in known and rank.get(k[:2],{}).get("rankUrl")!=url:
                excluded["otherLocale"]+=1;continue
            original.setdefault(k[:2],word)
            add(metrics[k],r)
            if date in days[-7:]:add(current[k],r)
            if date in days[-14:-7]:add(previous[k],r)
    return gsc,pages,rank,known,original,metrics,previous,current,excluded,cat

def generate(base,day):
    root=base/"data"/day
    gsc,pages,rank,known,words,metrics,before,now,skips,cat=sources(base,day)
    plans=value(root/"plans.json")
    if plans["asOf"]!=day or plans["runDate"]!=day:raise ValueError("wrong plan date")
    week,nxt=plans["weeks"]
    tasks=collections.defaultdict(list)
    for period in [week,nxt]:
        for t in planned(period["flatkeyTasks"]):
            tasks[t["pageUrl"]].append(t)
    def link(url):
        pool={t["id"] for t in tasks[url] if t["status"] not in ("verified","cancelled","rejected")}
        return next(iter(pool)) if len(pool)==1 else None
    old={}
    # Never treat a new observation date as a new organic rank measurement.
    for directory in sorted((base/"data").glob("20??-??-??"), reverse=True):
        if directory.name>=day or not (directory/"rank-history.json").exists():continue
        for rec in value(directory/"rank-history.json"):
            if rec["market"] in {"US","ES"}:
                old[rec["market"],clean(rec["keyword"])]=rec
        break
    table=[]
    rankKeys={(c,q,t["rankUrl"]) for (c,q),t in rank.items()}
    for k in rankKeys | metrics.keys():
        c,q,url=k
        r=rank.get((c,q)) if k in rankKeys else None
        m=metrics.get(k)
        prev=old.get((c,q))
        prior=(prev["rank"] if prev["checkedAt"]<r["checkedAt"] else prev["prior"]) if r and prev else None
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
    missing=[r for r in live if r["url"] not in pages or not allowed(locale(r["url"]))]
    changed=[r for r in live if r["prior"] is not None and r["rank"]-r["prior"]>=5]
    grouped=collections.defaultdict(list)
    for r in live:grouped[r["market"],r["url"]].append(r)
    issues=[]
    for r in (missing+changed)[:10]:
        c,url=r["market"],r["url"]
        if any(a["url"]==url for a in issues):continue
        omitted=r in missing
        issues.append(action("技术检查" if omitted else "排名下降",r["keyword"]+" · "+c,
            (f"英语原词实查第 {r['rank']} 名，实际命中其他语言页。核对英语承接页，保留历史命中地址。" if not allowed(locale(url)) else f"实查第 {r['rank']} 名，实际命中页未出现在本次网站地图。" if omitted else f"原词从第 {r['prior']} 名移至第 {r['rank']} 名。"),
            "核对原地址、真实可用性、跳转及收录。模型列表隐藏与控制台支持分开核验。" if omitted else "核对同市场排名页、内容版本和竞争页，沿原任务验证原因。",url,link(url)))
    for (_,url),terms in sorted(grouped.items(),key=lambda x:(-len(x[1]),x[0])):
        shortlist=[r for r in terms if 11<=r["rank"]<=20]
        if not shortlist or not allowed(locale(url)) or url not in pages or any(a["url"]==url for a in issues):continue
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
                f"连续两段 7 天有回执，点击 {b['clicks']} → {a['clicks']}，展示 {b['impressions']} → {a['impressions']}。",
                "先拆解曝光、点击率、需求、页面版本及注册。复用原任务，证据充分时送审加推或改进。"))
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
        section("英语和西语排名",f"美国和西班牙共 {count(lambda r:r['market'] in ('US','ES'))} 个实查排名词。全部市场前十 {count(lambda r:r['rank']<=10)} 个，第 11–20 名 {count(lambda r:11<=r['rank']<=20)} 个。{len(hold)} 个历史词本期缺回执，保留追踪，缺行不作跌出。"),
        section("按词与页面核对",f"网站地图 {len(pages)} 个网址。GSC 有 {len(metrics)} 组主市场、查询和页面记录，其中 {sum(r['source']=='SERP + GSC' for r in live)} 组与自然排名的词、市场、实际页面一致。{len(fresh)} 组仅有 GSC 且有点击或至少 10 次展示，先查意图。"),
        section("观察范围",f"当前列表展示 {len(visible)} / {len(table)} 组，先列自然名次，再按点击和展示列 GSC 观察。已保留完整本地明细。URL 含参数、未核实网页及跨语种非目标记录不作为新增任务。GSC 未返回的查询不计零，页面总量另查。"),
        section("工作周",f"本周 {week['start']} 至 {week['end']}，Flatkey 英西语共 {len(planned(week['flatkeyTasks']))} 项，下周 {len(planned(nxt['flatkeyTasks']))} 项。同一网址先查在途任务，系统不会修改已确认排期。")
    ],issues)
    entry["rankings"]=visible
    dump(root/"daily.json",entry)
    stats=dict(day=day,ranked=len(live),organicUrls=len({r['url'] for r in live}),matching=sum(r["source"]=="SERP + GSC" for r in live),signals=len(metrics),gscOnly=len(discoveries),screened=len(fresh),visible=len(visible),total=len(table),newActions=len(issues),kinds=dict(collections.Counter(a['kind'] for a in issues)),absent=len(hold),excluded=dict(skips))
    dump(root/"summary.json",stats)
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
    tasks=planned(week["flatkeyTasks"])
    stages=collections.Counter(t["status"] for t in tasks)
    active=[t for t in tasks if t["status"] not in ("verified","rejected","cancelled")]
    groups=collections.defaultdict(list)
    for t in tasks:groups[t["dueDate"]].append(t)
    deliveries=[t for t in week["flatkeyTasks"] if t.get("pageFollowUp") and not allowed(t.get("language")) and t["status"] not in ("verified","rejected","cancelled")]
    activeLanguages=collections.Counter(t["language"] for t in active)
    secs=[section("英西语执行范围",f"下周待跟进 {len(active)} 项，其中英语 {activeLanguages['en']} 项，西语 {activeLanguages['es-ES']} 项。另有 {len(deliveries)} 项多语交付。源页发布后按各站支持语言逐项补齐。"),
          section("原计划与交付",f"{week['planId'] or '下一周暂缺原排期'} · 版本 {week['version']} · 读回 {week['status']}。全站英西语 {len(planned(week['tasks']))} 项，Flatkey {len(tasks)} 项，已验收 {stages['verified']} 项。原有交付日、发布权限及所有审批保持。")]
    for d,ts in sorted(groups.items(),key=lambda a:a[0] or ''):
        secs.append(section((d or "待核日期")+f" · {len(ts)} 项","、".join(t["keyword"] or t["title"] for t in ts if t["status"]!="verified") or "本日事项已验收。"))
    candidates=[a for a in entry["actions"] if not a["taskId"]]
    secs.append(section("新增建议",f"{len(candidates)} 个方向尚未匹配唯一在途任务。先查原页、待审和预留意图。研究通过后再分配确认可用的名额，热点走独立通道。"))
    actions=[action("周计划审核","核定下周安排与增量研究",f"原计划待跟进 {len(active)} 项，增量线索 {len(candidates)} 项。","对照正式排期与周四复盘，确认应沿原任务补证的页面、独立加推及需调整的事项。选择跟进不会自动发布或改期。",key=week["start"])]
    for t in active:
        actions.append(action("原排期",t["title"],f"{t['dueDate']} · {t['country']} · {t['status']} · {t['keyword'] or '待核原词'}",
           '沿原任务核搜索意图、模板、内链和转化路径。上线后把确切版本和 7 / 14 / 28 天效果回填原单。',t['pageUrl'] if proper(t['pageUrl']) else None,t['id']))
    for t in deliveries:
        actions.append(action("多语交付",t["title"],f"{t['dueDate']} · {t['language']} · 保留原本地化工作",
            "沿原页核译文与原任务、真实交互、规范网址及双端页面。通过后沿原审批交付，不新增关键词名额。",t["pageUrl"] if proper(t["pageUrl"]) else None,t["id"]))
    result=report(day,"-weekly","下周排期与增长建议",f"英西语待做 {len(active)} 项 · 多语言交付 {len(deliveries)} 项 · 已验收 {stages['verified']} 项",
                  f"北京 {week['start']} 至 {week['end']} · 周五至周四",secs,actions)
    # Keep the current week's manually reviewed shortlist when the timetable refreshes.
    review=weekly_review(root,week["start"])
    if review is not None:
        reviewed,shortlist=review
        existing={clean(t["keyword"]) for t in tasks if t.get("keyword")}
        addresses={a["url"] for a in entry["actions"] if a.get("url")}
        extras=[item for item in shortlist if proper(item.get("url"))
                and allowed(locale(item["url"])) and compatible(item["title"])
                and clean(item["title"]) not in existing and item["url"] not in addresses]
        result["sections"].append(section("候选研究与正式排期",f"{reviewed} 复核的清单与当期周计划内原词及巡检跟进网址去重后，另有 {len(extras)} 个英西语原页研究方向。均未占用交付名额，先核同市场前十和已上线版本。"))
        result["actions"].extend(extras)
    write_weekly(root,result)
    if (root/"astra-audit.json").exists():
        a=value(root/"astra-audit.json");b=a["publishedBlogs"];tools=a["tools"];items=[]
        checked=value(root/"astra-en-es.json") if (root/"astra-en-es.json").exists() else []
        liveBlogs=[x for x in b["rows"] if allowed(locale(x["pageUrl"]))]
        for x in liveBlogs:
            finished=x["status"]=="verified"
            items.append(action("热点 · 已验收" if finished else "热点 · 发布对账",x["keyword"],
              x["market"]+" · 官网已核实上线 · "+("原任务已验收" if finished else "工作台为计划中，正式话题和关键词仍待绑定"),
              "复查上线后第 7、14、28 天点击、注册与首次调用。" if finished else "核对原稿版本、正式原词和话题，沿原任务补齐发布回执。禁止重新发稿。",
              x["pageUrl"],x["id"]))
        for code,title in [("api-cost-calculator","API 成本计算器"),("video-timestamp-review","视频时间戳复核"),("persistent-request-builder","长任务请求构建器")]:
            receipt="、".join(("测试" if r["domain"].startswith("staging") else "正式")+r["language"]+" "+str(r["status"] or "待核") for r in checked if r["code"]==code)
            items.append(action("热点 · 工具验收","Astra · "+title,receipt or "待核对英语和西语的测试与正式地址。",
               "核对英语和西语的真实输入、复制和导出、工具市场和获取 API Key。正式版获批并验收后再将博客、工具和同语种产品页互链。",SITE+"/tools/astra/"+code,
               (a.get("taskIds") or {}).get(code)))
        for x in a.get("research",[]):
            if not allowed(x.get("language")) or not compatible(x["keyword"]):continue
            items.append(action("热点 · 研究",x["keyword"],"已登记选题，须核对现有草稿、当前任务及同语种已发布文章。",
             "核当地搜索结果与相同意图。复用草稿，仅在发布依据齐全时推进。",None,x["id"]))
        dump(root/"astra.json",report(day,"-hotspot-astra","GPT-6.3 Astra · 热点专题",f"英语已上线 {len(liveBlogs)} 篇 · 需对账 {sum(x['status']!='verified' for x in liveBlogs)} 篇 · 3 个工具待验收","英语和西语 · 官网工具与博客",[
          section("博客","工作台与 Blogger 分别核验。正式发布按原地址和原版本计一次。"),
          section("工具",f"英西语测试站同语页面返回 200 共 {sum(r['status']==200 and (r.get('lang') or '').startswith(r['language']) and bool(r.get('h1')) for r in checked if r['domain'].startswith('staging'))} 项。正式站 {sum(r['status']==404 for r in checked if r['domain']== 'flatkey.ai')} 个抽查地址返回 404。确认正式可用后再补链接。")
        ],items))

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--day",default=dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date().isoformat())
    parser.add_argument("--root",type=Path,default=ROOT)
    args=parser.parse_args()
    dt.date.fromisoformat(args.day)
    print(json.dumps(generate(args.root,args.day),ensure_ascii=False))
    bundle(args.root,args.day)
