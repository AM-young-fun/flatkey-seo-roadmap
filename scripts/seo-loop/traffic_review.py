"""Independent GA4 cohorts and supplementary GSC observations. Do not attribute filters causally."""
from analyze import value, dump, section, shift
from release_windows import rows, metric

ZONE="America/Los_Angeles"
HOSTS=["flatkey.ai","www.flatkey.ai","console.flatkey.ai"]
TITLE="全量与排除中国大陆的流量"


def exact(name, val):
    return dict(filter=dict(fieldName=name,stringFilter=dict(matchType="EXACT",value=val,caseSensitive=True)))


def sessions(result, start, end, omit):
    filters=[dict(filter=dict(fieldName="hostName",inListFilter=dict(values=HOSTS,caseSensitive=False))),exact("eventName","session_start")]
    if omit:
        filters.append(dict(notExpression=exact("countryId","CN")))
    request=dict(dateRanges=[dict(startDate=start,endDate=end)],dimensionFilter=dict(andGroup=dict(expressions=filters)),
                 dimensions=[dict(name="date"),dict(name="sessionDefaultChannelGroup")],metrics=[dict(name="sessions")],limit="10000")
    if result.get("request")!=request or not result.get("ok") or not result.get("checkedAt"):
        return
    data=result["data"]
    meta=data["metadata"]
    if (meta.get("timeZone")!=ZONE or any(meta.get(k) for k in ("subjectToThresholding","dataLossFromOtherRow","samplingMetadatas"))
            or len(data.get("rows",[]))!=data.get("rowCount") or data["rowCount"]>=10000):
        return
    dates=[shift(start,i).replace("-","") for i in range(14)]
    seen={}
    for row in data["rows"]:
        date,channel=[v["value"] for v in row["dimensionValues"]]
        n=int(row["metricValues"][0]["value"])
        if date not in dates or (date,channel) in seen or n<0:
            return
        seen[date,channel]=n
    if {k[0] for k in seen}!=set(dates):
        return
    return [{channel:sum(n for (d,c),n in seen.items() if d in period and (not channel or c==channel))
             for channel in ("","Organic Search","Paid Social") if not channel or any(d in period and c==channel for d,c in seen)}
            for period in (dates[:7],dates[7:])]


def search_result(r, start, end, filters=None):
    if not r.get("ok") or not r.get("checkedAt"):
        return
    criteria = [dict(groupType="and",filters=[dict(dimension=k,operator="equals",expression=v) for k,v in filters])] if filters else []
    data=rows(dict(request=r["request"],result=r["data"],status="ok"),start,end,
              [] if filters else ["country"],"byPage" if filters else "byProperty",criteria)
    if not filters:
        data=[row for row in data if row.get("keys")==["chn"]]
    if len(data)==1 and (not filters or not data[0].get("keys")):
        return metric(data[0])


def summarize(data, start, end):
    total=sessions(data["all"],start,end,False)
    excluding=sessions(data["excludingCN"],start,end,True)
    if not total or not excluding:
        return "GA4 同窗回执缺失或受限，暂不计算变化。"
    def pair(periods,channel):
        return " → ".join(str(t.get(channel,"缺行")) for t in periods)
    text=(f"Flatkey 官网及控制台，按洛杉矶 {start} 至 {shift(end,-7)} 对比 {shift(end,-6)} 至 {end}。"
          f"GA4 会话 {pair(total,'')}，排除中国大陆后 {pair(excluding,'')}。"
          f"自然搜索会话 {pair(total,'Organic Search')}，排除后 {pair(excluding,'Organic Search')}。"
          f"付费社交会话 {pair(total,'Paid Social')}。")
    country=data.get("country",{})
    china=[search_result(country.get(name,{}),a,b) for name,a,b in (
        ("before",start,shift(end,-7)),("after",shift(end,-6),end))]
    if all(china):
        text+=f"独立 GSC Web 定稿，中国大陆点击 {pair(china,'clicks')}，展示 {pair(china,'impressions')}。"
    return text+"按地区分组，不能据此认定 GA4 过滤器导致变化。需核配置生效时间。"


def confirm(item, record, start, end):
    t=record["target"]
    if (t["id"]!=item["id"] or t["scope"]!="query-page-market" or t["url"]!=item["url"]
            or t["keyword"]+" · "+t["market"]!=item["title"] or t["market"] not in ("US","ES","BR")):
        return False
    filters=[("page",t["url"]),("country",{"US":"usa","ES":"esp","BR":"bra"}[t["market"]]),("query",t["keyword"])]
    b=search_result(record["before"],start,shift(end,-7),filters)
    a=search_result(record["after"],shift(end,-6),end,filters)
    if not a or not b or not a["impressions"] or not b["impressions"]:
        return False
    delta=a["clicks"]-b["clicks"]
    if abs(delta)<3 or a["impressions"]+b["impressions"]<15 or (delta<0)!=(item["kind"]=="点击下滑"):
        return False
    item["reason"]=(f"GSC Web 同页原词整段定稿，洛杉矶 {start} 至 {shift(end,-7)} 与 {shift(end,-6)} 至 {end}。"
                    f"点击 {b['clicks']} → {a['clicks']}，展示 {b['impressions']} → {a['impressions']}，"
                    f"点击率 {b['ctr']*100:.2f}% → {a['ctr']*100:.2f}%，平均位置 {b['averagePosition']:.2f} → {a['averagePosition']:.2f}。"
                    "逐日明细存在缺行，此处直接使用两次整段查询。")
    item["next"]=("拆解需求、展示和点击率变化，核对同词其他承接页、品牌与非品牌趋势和注册。"
                  "平均位置与自然实查分开，确认原因后再决定是否改稿。")
    return True


def enrich(folder, day):
    file=folder/"traffic-check.json"
    if not file.exists():
        return
    data=value(file)
    gsc=value(folder/"gsc.json")
    end=gsc["end"]
    start=shift(end,-13)
    report=value(folder/"daily.json")
    if (data["day"]!=day or report["day"]!=day or data["property"]!="541304395" or data["zone"]!=ZONE
            or data["site"]!="sc-domain:flatkey.ai" or gsc["property"]!=data["site"] or gsc["gaps"]
            or data["end"]!=end or data["start"]!=start or gsc["days"][-14:]!=[shift(start,i) for i in range(14)]):
        return
    report["sections"]=[s for s in report["sections"] if s["title"]!=TITLE]+[section(TITLE,summarize(data,start,end))]
    admin=folder/"foundation"/"ga4-configuration.json"
    if admin.exists() and value(admin).get("history")==403:
        report["sections"][-1]["body"]+=" 当前账号无权读取 GA4 配置变更历史。"
    matched=0
    for item in report["actions"]:
        raw=data["queries"].get(item["id"])
        if (raw and item["kind"] in ("点击下滑","点击增长","增长加推") and item["reason"].startswith("待核")
                and "缺行" in item["reason"] and "未推进" not in item["reason"] and confirm(item,raw,start,end)):
            matched+=1
    dump(folder/"daily.json",report)
    return matched
