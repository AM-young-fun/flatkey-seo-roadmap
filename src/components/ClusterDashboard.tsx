"use client";

import { useState } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import type { ClusterWeek } from "@/lib/cluster-week";
import { loopLabels as labels } from "@/lib/loop-labels";
import type { OverviewPeriod, OverviewReport } from "@/lib/library-overview";
import { useOverviewRead } from "./useSeoAnalytics";
import { PageHeader } from "./PageHeader";
import { ClusterColdStart } from "./ClusterColdStart";
import { Weeks } from "./OverviewWeeks";
import Link from "./AppLink";
import s from "./ClusterDashboard.module.css";
import overview from "./LibraryOverview.module.css";

const fmt = (n?: number | null) => n == null ? "—" : n.toLocaleString("zh-CN",{maximumFractionDigits:1});
type ClusterSite = ClusterWeek["sites"][number];
type Site = Omit<ClusterSite,"domain"> & { domain: ClusterSite["domain"]|"flatkey.ai" };
function Delta({ value, prior, position=false }: { value:number|null; prior:number|null; position?:boolean }) {
  if (value==null) return null;
  if (prior==null) return <small>上期待核</small>;
  const change = Number((value-prior).toFixed(1));
  const result=position?-change:change;
  return <small title={"上期 "+fmt(prior)} className={result>0?s.gain:result<0?s.loss:undefined}>
    {change>0?"+":""}{fmt(change)}
  </small>;
}

type SiteMetric="sessions"|"clicks"|"impressions"|"position"|"registrations";
// A sparse archive is evidence only for its actual dates. Do not add across
// holes or compare a partial subtotal with the preceding whole interval.
function MetricValue({site,metric}:{site:Site;metric:SiteMetric}) {
  const {current,previous}=site;
  const value=current[metric];
  if(metric==="position"&&current.impressions===0)return <small>无展示</small>;
  if (value!==null) return <>{fmt(value)}<Delta position={metric==="position"} value={value} prior={previous[metric]}/></>;
  const rows=current.daily;
  const search=metric!=="sessions"&&metric!=="registrations";
  const valid=(row:typeof rows[number])=>row[metric]!==null && (metric!=="position" || !!row.impressions);
  let last=rows.length-1;
  while(last>=0 && !valid(rows[last]))last--;
  if(last<0)return <>—</>;
  let first=last;
  if(metric!=="registrations")while(first>0 && valid(rows[first-1]))first--;
  const portion=rows.slice(first,last+1);
  const observed=metric==="position"
    ? portion.reduce((sum,d)=>sum+d.position!*d.impressions!,0)/portion.reduce((sum,d)=>sum+d.impressions!,0)
    : portion.reduce((sum,d)=>sum+d[metric]!,0);
  const start=rows[first].date, end=rows[last].date;
  return <><b className={s.partial}>{fmt(observed)}</b>
    <small title={start+" – "+end}>{start.slice(5)}{first!==last&&" – "+end.slice(5)}</small>
    <small>{search?"GSC":"GA4"} {portion.length}/{rows.length} · {labels.partial}</small></>;
}

function flatkeyRow(report: OverviewReport): Site {
  const plan=report.editorial;
  const target=plan?.target??null;
  return {...report.site,domain:"flatkey.ai",coldStart:null,name:"Flatkey",timezone:"America/Los_Angeles",monitor:false,
    plan:plan?{siteDomain:"flatkey.ai",mode:"content",target,reserved:plan.reserved,days:[],tasks:[],
      remaining:target===null?null:Math.max(0,target-plan.reserved),
      excess:target===null?null:Math.max(0,plan.reserved-target)}:null};
}

function Issues({site,blocked}:{site:Site;blocked?:number}) {
  const {current,previous,monitor,plan}=site;
  const issues:string[]=[];
  if (current.daily.length) {
    if (current.sessions===null) issues.push("GA4 "+current.gaDays+"/"+current.daily.length);
    if (current.impressions===null) issues.push("GSC 缺 "+current.daily.filter(d=>d.clicks===null).map(d=>d.date.slice(5)).join("、"));
    else if (current.impressions>0 && current.position===null) issues.push("平均位置 · "+labels.review);
    if (current.registrations===null) issues.push("缺少区间去重注册");
    if ((["sessions","clicks","impressions","position","registrations"] as const).some(k=>
      current[k]!==null && previous[k]===null)) issues.push("上期待核");
  }
  if (!monitor && plan?.target==null) issues.push("周计划待核");
  if (plan?.excess) issues.push("超额 "+fmt(plan.excess));
  if (blocked) issues.push(labels.waiting+" "+fmt(blocked));
  return <span className={s.issues} data-label={labels.error}>{issues.length
    ? issues.map(issue=><small className={s.loss} key={issue}>{issue}</small>) : "—"}</span>;
}

function ColdStart({site}:{site:Site}) {
  const data=site.coldStart;
  const {evidence,migration:w}=data??{};
  const b=evidence?.baseline,a=evidence?.attribution;
  return <div className={s.baseline}>
    <div className={s.caption}><h3>冷启动基线</h3>
      {data && <small>{labels.saved} {data.sourceDay}{data.stale && " · "+labels.stale}</small>}
      {data?.safetyReview && <small className={s.loss}>专项安全审核 · {labels.review}</small>}
    </div>
    {evidence && b ? <>
      <p>{evidence.start} 至 {evidence.end}
        {a && <> · {a.phase==="before-readback"?"核验前":a.phase==="mixed"?"跨核验日":a.phase==="after-readback"?"核验后":labels.pending}</>}
      </p>
      <div className={s.metrics}>
        <div><small>GA4 · 全渠道</small><strong>会话 {fmt(b.sessions)}</strong><span>自然会话 {fmt(b.organicSessions)} · 浏览量 {fmt(b.pageViews)}</span></div>
        <div><small>GSC · 平均位置</small><strong>{fmt(b.position)}</strong><span>点击 {fmt(b.clicks)} · 展示 {fmt(b.impressions)}</span></div>
        <div><small>收录 · 已核样本</small><strong>{fmt(b.indexPass)} / {fmt(b.indexSample)}</strong><span>通过 / 抽样</span></div>
        <div><small>历史排名 · US</small><strong>前 10 名 {fmt(b.top10)}</strong><span>有排名词数 {fmt(b.rankedTargets)}</span></div>
      </div>
      <div className={s.caption}><h3>来源归因 · Flatkey</h3>
        {a?.readbackDay && <small>{labels.checkedAt} {a.readbackDay} · 链接 UTM 覆盖 {fmt(a.taggedLinks)} / {fmt(a.links)}</small>}
      </div>
      {a ? <>
        <p className={s.attribution}>
          <span>{evidence.start} 至 {evidence.end}</span><span>出站点击 {fmt(a.outboundClicks)}</span>
          <span>UTM 到站会话 {fmt(a.taggedSessions)}</span><span>来源域会话 {fmt(a.referralSessions)}</span>
          <span>会话来源注册 {fmt(a.registrationUsers)}</span><span>关联注册 {fmt(a.joinedRegistrations)}</span>
          <span>转化率 {fmt(a.conversionRate)}</span>
        </p>
        <small className={s.loss}>发布后首个完整日（Flatkey） {a.firstFullDay??"—"}
          {a.phase!=="after-readback" && " · 发布后效果待验证"} · 暂无可核归因</small>
      </> : <small>{labels.gap}</small>}
    </> : <small>{labels.absent}</small>}
    {w && <div className={s.proposal}>
      <div className={s.caption}><h3>调整建议 · {labels.readOnly}</h3>
        <small>{w.start} 至 {w.end} · {labels.version} {fmt(w.version)}</small></div>
      <p>原排期 {fmt(w.originals)} · 保留原单 {fmt(w.locked)}（超额 {fmt(w.lockedExcess)}） · 待验证 {fmt(w.conditional)}
        {" · "}候补 {fmt(w.waitlist)} · 空余 {fmt(w.vacant)} / {fmt(w.target)}</p>
      {(w.conflicts>0 || w.unknownLanguage>0) && <small className={s.loss}>冲突 {fmt(w.conflicts)} · 原始语言未知 {fmt(w.unknownLanguage)}</small>}
    </div>}
  </div>;
}

function Detail({ site, week }: {site:Site; week:string}) {
  const plan = site.plan;
  const query = new URLSearchParams({site:site.domain,planWeek:week});
  return <section id="cluster-detail" className={s.detail} aria-label={site.name}>
    <header><div><h2>{site.name}</h2><small>{site.domain} · GA4 {site.timezone} · GSC America/Los_Angeles</small></div>
      <div className={s.actions}>
        <Link href={"/library?collection=global&"+query}>全部搜索原词 <ArrowRight size={14}/></Link>
        {!site.monitor && <>
        <Link href={"/library?" + query}>总词库 <ArrowRight size={14}/></Link>
        <Link href={"/knowledge?tab=competitors&" + query}>竞品分析</Link>
        <Link href={"/knowledge?" + query}>品牌知识库</Link>
        </>}
      </div>
    </header>
    {site.current.daily.length > 0 && <div className={s.days}>
      {site.current.daily.map((row, i) => <div key={row.date}>
        <time dateTime={row.date}>{row.date.slice(5)}</time>
        <strong>{fmt(row.sessions)} <Delta value={row.sessions} prior={site.previous.daily[i]?.sessions ?? null}/></strong>
        <small>自然搜索会话</small>
        <p>点击 {fmt(row.clicks)} · 展示 {fmt(row.impressions)}</p>
        <small>平均位置 {fmt(row.position)}{row.registrations!==null&&<> · 注册 {fmt(row.registrations)}</>}</small>
      </div>)}
    </div>}
    {!site.monitor && <ColdStart site={site}/>}
    {!site.monitor && <div className={s.plan}>
      <h3>{labels.plan} · {week}</h3>
      {plan && plan.target != null ? <>
        <p>配额 {fmt(plan.target)} 已占 {fmt(plan.reserved)} 空余 {fmt(plan.remaining)} 超额待核 {fmt(plan.excess)}</p>
        <div className={s.timeline}>{plan.days.map(day=><div key={day.date}>
          <span>{day.date.slice(5)}</span>
          <b>{fmt(day.reserved)}{day.target != null && " / " + day.target}</b>
          {day.assigned!==null&&day.reserved!==null&&day.assigned>day.reserved&&
            <small className={s.loss}>超额待核 {fmt(day.assigned-day.reserved)}</small>}
        </div>)}</div>
        {plan.tasks.length===0&&<p>{plan.reserved===0?"未排期":"周计划待核"}</p>}
        {plan.tasks.length > 0 && <details><summary>原任务 · {plan.tasks.length}</summary>
          {plan.tasks.map(task=><div className={s.record} key={task.id}>
            <time>{task.date}</time><span>{task.kind}</span><span>{task.action}
              <small className={task.counted?undefined:s.loss}> · {task.counted?"已占":labels.pending}</small></span>
            <Link href={"/library?"+new URLSearchParams({site:site.domain,planWeek:week,q:task.id})}>{task.id}</Link>
          </div>)}
        </details>}
      </> : <p>周计划待核</p>}
    </div>}
  </section>;
}

export function ClusterSummary({week, expanded=false, initialSite, primary, onSelect}: {week:string; expanded?:boolean; initialSite?:string; primary?:OverviewReport; onSelect?:(domain:string)=>void}) {
  const {data, error, retry, pending} = useOverviewRead<ClusterWeek>("/api/seo/cluster-week?planWeek=" + encodeURIComponent(week));
  const [selected, setSelected] = useState(initialSite || "rackrate.org");
  const rows:Site[]=[...(data?.sites||[])].sort((a,b)=>Number(a.monitor)-Number(b.monitor));
  if(primary)rows.unshift(flatkeyRow(primary));
  const title=expanded?"五站表现":primary?"六站 SEO 成果":"集群站点";
  const focus = data?.sites.find(site=>site.domain===selected) ?? data?.sites.find(site=>!site.monitor);
  return <section className={s.section} aria-busy={pending}>
    <header><h2>{title}</h2>
      {!expanded && <Link href={"/clusters?planWeek=" + week}>查看全部 <ArrowRight size={15}/></Link>}
    </header>
    {error && <p role="alert">{error} <button type="button" onClick={retry}>重新加载</button></p>}
    {!data && pending && <p role="status">正在读取各站流量…</p>}
    {(data||primary)&&<>
      {data&&<p className={s.note}>{data.interval ? <>本期 {data.interval.current.start} 至 {data.interval.current.end} 对比上周同期 {data.interval.previous.start} 至 {data.interval.previous.end}</> : !primary&&"该周还没有完整统计日。"}</p>}
      <div className={expanded?s.cards:s.table} role="group" aria-label={title}>
        {!expanded && <div className={s.labels}>{["站点","自然会话","GSC 点击","展示","平均位置","自然注册","内容进度",labels.error].map(label=><span key={label}>{label}</span>)}</div>}
        {rows.map(site=>{
          const {plan}=site;
          const main=site.domain==="flatkey.ai";
          const content=<>
            <span className={s.identity}><b>{site.name}</b><small>{site.domain}</small></span>
            <span data-label="自然会话"><MetricValue site={site} metric="sessions"/></span>
            <span data-label="GSC 点击"><MetricValue site={site} metric="clicks"/></span>
            <span data-label="展示"><MetricValue site={site} metric="impressions"/></span>
            <span data-label="平均位置"><MetricValue site={site} metric="position"/></span>
            <span data-label="自然注册"><MetricValue site={site} metric="registrations"/></span>
            <span data-label="内容进度">{site.monitor ? "仅观察" : plan?.target != null ? fmt(plan.reserved) + " / " + fmt(plan.target) : "待核"}
              {main&&!!primary?.editorial?.burst&&<small>{labels.burst} +{primary.editorial.burst}</small>}
            </span>
            <Issues site={site} blocked={main?primary?.editorial?.blocked:undefined}/>
            <ChevronRight size={16} aria-hidden="true"/>
          </>;
          return expanded ? <button key={site.domain} type="button" className={s.line}
            aria-controls="cluster-detail" aria-pressed={site.domain===focus?.domain} onClick={()=>{
              setSelected(site.domain);
              onSelect?.(site.domain);
              const detail=document.getElementById("cluster-detail");
              if (detail && detail.getBoundingClientRect().top > window.innerHeight * .75)
                detail.scrollIntoView({block:"start"});
            }}>{content}</button> :
            <Link className={s.line} key={site.domain} href={main?"/library?view=plan&planWeek="+week:"/clusters?planWeek="+week+"&site="+site.domain}>{content}</Link>;
        })}
      </div>
      <p className={s.note}>会话按各站 GA4 时区统计。GSC 和整段去重注册按洛杉矶时间统计，缺项显示 —。内容进度按已占名额和当周配额计算。</p>
      {expanded && focus && <Detail site={focus} week={week}/>}
      {expanded && data && <ClusterColdStart review={data.channelReview}/>}
    </>}
  </section>;
}

export function ClusterDashboard({period,site}:{period:OverviewPeriod;site?:string}) {
  return <DashboardWeek key={period.start+"-"+(site??"")} period={period} site={site}/>;
}

function DashboardWeek({period,site}:{period:OverviewPeriod;site?:string}) {
  const [selected,setSelected] = useState(site);
  return <main className={overview.root}>
    <PageHeader active="clusters" planWeek={period.start}/>
    <div className={overview.title}><h1>集群站点</h1><Weeks period={period} path="/clusters" site={selected}/></div>
    <ClusterSummary key={period.start} week={period.start} expanded initialSite={selected} onSelect={setSelected}/>
  </main>;
}
