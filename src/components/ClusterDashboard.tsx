"use client";

import { useState, useLayoutEffect, useRef } from "react";
import type { BrowserOverviewView } from "@/lib/seo-signals";
import { NativeSessions } from "./NativeSessions";
import { ObservationSwitch } from "./OverviewBrowser";
import { useSearchParams } from "next/navigation";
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
import { browserForDisplay, displayWeekEnd } from "@/lib/overview-display-scope";

const fmt = (n?: number | null) => n == null ? "—" : n.toLocaleString("zh-CN",{maximumFractionDigits:1});
type ClusterSite = ClusterWeek["sites"][number];
type SitePeriod = ClusterSite["current"] & {sessionBasis?:"period"|"daily";sessionProvisional?:boolean};
type Site = Omit<ClusterSite,"domain"|"current"|"previous"> & {
  domain: ClusterSite["domain"]|"flatkey.ai"; current:SitePeriod; previous:SitePeriod;
};
function Delta({ value, prior, position=false }: { value:number|null; prior:number|null; position?:boolean }) {
  if (value==null) return null;
  if (prior==null) return <small>上期待核</small>;
  const change = Number((value-prior).toFixed(1));
  const result=position?-change:change;
  return <small title={"上期 "+fmt(prior)} className={result>0?s.gain:result<0?s.loss:undefined}>
    {change>0?"+":""}{fmt(change)}
  </small>;
}

const metricLabels = {
  sessions: "自然会话", clicks: "GSC 点击", impressions: "展示", position: "平均位置", registrations: "自然注册",
};
type SiteMetric = keyof typeof metricLabels;
const metrics = Object.keys(metricLabels) as SiteMetric[];
const trafficMetrics = metrics.filter(metric=>metric!=="registrations");
const siteMetrics = (domain:string) => domain==="flatkey.ai" ? metrics : trafficMetrics;
type ClusterTab = SiteMetric | "plan" | "issues";
type Select = (site: string, tab: ClusterTab) => void;
const tabLabels = { ...metricLabels, plan: "内容进度", issues: labels.error };
function clusterHref(week: string, site: string, tab: ClusterTab) {
  return "/clusters?" + new URLSearchParams({planWeek: week, site, tab});
}
function clusterTab(value: string | null, domain:string, monitor = false): ClusterTab {
  if (value === "issues" || (value === "plan" && !monitor)) return value;
  return siteMetrics(domain).find(id => id === value) ?? "sessions";
}

// A sparse archive is evidence only for its actual dates. Do not add across
// holes or compare a partial subtotal with the preceding whole interval.
function MetricValue({site,metric}:{site:Site;metric:SiteMetric}) {
  const {current,previous}=site;
  const value=current[metric];
  if(metric==="position"&&current.impressions===0)return <small>无展示</small>;
  if(metric==="sessions" && value!==null){
    if(current.sessionProvisional)return <>{fmt(value)}<small>日内数据</small></>;
    if(previous.sessionProvisional)return <>{fmt(value)}<small>上期待核</small></>;
    if(previous.sessions!==null&&current.sessionBasis!==previous.sessionBasis)
      return <>{fmt(value)}<small>口径不同，暂不比较</small></>;
  }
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

function siteIssues(site: Site, blocked?: number) {
  const {current,previous,monitor,plan}=site;
  const issues:string[]=[];
  if (current.daily.length) {
    if (current.sessions===null) issues.push("GA4 "+current.gaDays+"/"+current.daily.length);
    if (current.impressions===null) issues.push("GSC 缺 "+current.daily.filter(d=>d.clicks===null).map(d=>d.date.slice(5)).join("、"));
    else if (current.impressions>0 && current.position===null) issues.push("平均位置 · "+labels.review);
    if (site.domain==="flatkey.ai" && current.registrations===null) issues.push("缺少区间去重注册");
    if (siteMetrics(site.domain).some(k=>
      current[k]!==null && previous[k]===null)) issues.push("上期待核");
  }
  if (!monitor && plan?.target==null) issues.push("周计划待核");
  const excess=(plan?.excess??0)-(plan?.allocation?.waitlist??0);
  if (excess>0) issues.push((plan?.allocation?"超额待核 ":"超额 ")+fmt(excess));
  if (blocked) issues.push(labels.waiting+" "+fmt(blocked));
  return issues;
}

function Issues({issues}:{issues:string[]}) {
  return <span className={s.issues}>{issues.length
    ? issues.map(issue=><small className={s.loss} key={issue}>{issue}</small>) : "—"}</span>;
}

function ColdStart({site}:{site:Site}) {
  const data=site.coldStart;
  const {evidence,migration:w}=data??{};
  const b=evidence?.baseline,a=evidence?.attribution;
  return <div className={s.baseline}>
    <div className={s.caption}><h3>冷启动基线</h3>
      {data && <small>{data.stale?"历史快照":labels.saved} {data.sourceDay}</small>}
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
        </p>
        <small className={s.loss}>发布后首个完整日（Flatkey） {a.firstFullDay??"—"}
          {a.phase!=="after-readback" && " · 发布后效果待验证"} · 暂无可核归因</small>
      </> : <small>{labels.gap}</small>}
    </> : <small>所选周暂无可核对的历史基线。</small>}
    {w && <div className={s.proposal}>
      <div className={s.caption}><h3>调整建议 · {labels.readOnly}</h3>
        <small>{w.start} 至 {w.end} · {labels.version} {fmt(w.version)}</small></div>
      <p>原排期 {fmt(w.originals)} · 保留原单 {fmt(w.locked)}（超额 {fmt(w.lockedExcess)}） · 待验证 {fmt(w.conditional)}
        {" · "}候补 {fmt(w.waitlist)} · 空余 {fmt(w.vacant)} / {fmt(w.target)}</p>
      {(w.conflicts>0 || w.unknownLanguage>0) && <small className={s.loss}>冲突 {fmt(w.conflicts)} · 原始语言未知 {fmt(w.unknownLanguage)}</small>}
    </div>}
  </div>;
}

type Editorial = OverviewReport["editorial"];

function Progress({site, editorial}: {site: Site; editorial?: Editorial}) {
  const {plan} = site;
  return <>{site.monitor ? "仅观察" : plan?.target != null ? fmt(plan.reserved) + " / " + fmt(plan.target) : "待核"}
    {plan?.allocation && <small>{plan.allocation.waitlist ? "另有 "+fmt(plan.allocation.waitlist)+" 项候补" : "预留 / 配额"}</small>}
    {!!editorial?.burst && <small>{labels.burst} +{editorial.burst}</small>}
  </>;
}

function daySnapshot(r:BrowserOverviewView,site:string) {
  const day=r.gsc.find(x=>x.site===site);
  const ga=r.ga4.find(x=>x.site===site&&x.start===r.cutoff&&x.end===r.cutoff&&x.kind==="organicSessions");
  const sessions=ga?.value??null;
  return {clicks:day?.clicks??null,impressions:day?.impressions??null,position:day?.position??null,
    sessions, registrations:null, issues:[...(sessions===null?["GA4 待核"]:[]),...(day?.clicks==null?["GSC 未返回明细"]:[])]};
}

function OverviewRow({site, week, editorial, latest}: {site: Site; week: string; editorial?: Editorial; latest?:BrowserOverviewView|null}) {
  const today=latest?daySnapshot(latest,site.domain):null;
  const href = (tab: ClusterTab) => clusterHref(week,site.domain,tab);
  return <div className={s.line}>
    <Link href={href("sessions")} className={s.identity} prefetch={false}>
      <b>{site.name}</b><small>{site.domain}</small><ChevronRight size={16} aria-hidden="true"/>
    </Link>
    {trafficMetrics.map(id => <Link key={id} className={s.cell} href={href(id)} prefetch={false} data-label={metricLabels[id]}>
      <span className={s.srOnly}>{site.name} · {metricLabels[id]} </span>{today?fmt(today[id]):<MetricValue site={site} metric={id}/>}
    </Link>)}
    {site.monitor ? <span data-label={tabLabels.plan}>仅观察</span> :
      <Link className={s.cell} href={href("plan")} prefetch={false} data-label={tabLabels.plan}>
        <span className={s.srOnly}>{site.name} · {tabLabels.plan} </span><Progress site={site} editorial={editorial}/>
      </Link>}
    <Link className={s.cell} href={href("issues")} prefetch={false} data-label={today?"数据状态":labels.error}>
      <span className={s.srOnly}>{site.name} · {today?"数据状态":labels.error} </span>{today&&!today.issues.length?<small>初步数据</small>:<Issues issues={today?.issues??siteIssues(site,editorial?.blocked)}/>}
    </Link>
  </div>;
}

const taskLabel:Record<string,string>={
  waitlist:"候补",research:"研究预留",preserve:"保留原单",complete:"原单已结",reconcile:"待核对",
  "over-capacity":"超额待核","check-duplicate":"待查重","check-evidence":"待补证",wait:"待复核",
  expire:"有效期待核","already-carried":"已结转",reverify:"待复核",excluded:"不计入",
};
const kindLabel:Record<string,string>={blog:"博客",landing:"落地页",cluster:"主题页",optimization:"优化",
  tool:"工具页",guide:"指南",comparison:"对比页"};
function Plan({site, week, editorial}: {site: Site; week: string; editorial?: Editorial}) {
  const {plan} = site;
  const a=plan?.allocation;
  return <div className={s.plan}>
      <h3>{labels.plan} · {week}</h3>
      {plan && plan.target != null ? <>
        {a ? <>
          <p>原单 {plan.tasks.length} · 预留 {fmt(plan.reserved)} / {fmt(plan.target)} · 空余 {fmt(plan.remaining)}
            {" · "}候补 {fmt(a.waitlist)} · 超额待核 {fmt((plan.excess??0)-a.waitlist)}</p>
          <p className={s.note}>预留中有 {fmt(a.research)} 项仍在研究。预留名额不计入已制作或已发布数量。</p>
          <small>计划版本 {a.planVersion} · 议程版本 {a.agendaVersion}{a.dispositionRevision>0&&" · 候补版本 "+a.dispositionRevision}</small>
        </> : <p>配额 {fmt(plan.target)} 已占 {fmt(plan.reserved)} 空余 {fmt(plan.remaining)} 超额待核 {fmt(plan.excess)}</p>}
        {site.domain==="flatkey.ai" && editorial && <p>
          {labels.research} {fmt(editorial.research)} · {labels.ready} {fmt(editorial.ready)} · {labels.waiting} {fmt(editorial.blocked)} · {labels.held} {fmt(editorial.held)}
        </p>}
        {!!plan.days.length && <div className={s.timeline}>{plan.days.map(day=><div key={day.date}>
          <span>{day.date.slice(5)}</span>
          <b>{fmt(day.reserved)}{day.target != null && " / " + day.target}</b>
          {day.assigned!==null&&day.reserved!==null&&day.assigned>day.reserved&&
            <small>{plan.tasks.filter(t=>t.date===day.date&&t.action==="waitlist").length===day.assigned-day.reserved?
              "候补 ":"超出配额 "}{fmt(day.assigned-day.reserved)}</small>}
        </div>)}</div>}
        {site.domain!=="flatkey.ai" && plan.tasks.length===0 &&<p>{plan.reserved===0?"未排期":"周计划待核"}</p>}
        {plan.tasks.length > 0 && <details><summary>原任务 · {plan.tasks.length}</summary>
          {plan.tasks.map(task=><div className={s.record} key={task.id}>
            <time>{task.date}</time><span>{kindLabel[task.kind]??task.kind}</span><span>{taskLabel[task.action]??labels.review}
              <small> · {task.counted?"占用名额":"不占名额"}</small></span>
            <Link href={"/library?"+new URLSearchParams({site:site.domain,planWeek:week,q:task.id})}>{task.id}</Link>
          </div>)}
        </details>}
      </> : <p>周计划待核</p>}
    </div>;
}

function DailyMetric({site, metric}: {site: Site; metric: SiteMetric}) {
  if (!site.current.daily.length) return <p className={s.note}>该周还没有完整统计日。</p>;
  const scalar=metric==="sessions"&&site.current.sessionBasis==="period";
  const sum=scalar&&site.current.daily.every(d=>d.sessions!==null)
    ?site.current.daily.reduce((n,d)=>n+d.sessions!,0):null;
  return <>
    {scalar&&<p className={s.note}>GA4 区间汇总 {fmt(site.current.sessions)} 次会话。
      {sum===null?"缺少明细的日期保留为空。":sum!==site.current.sessions&&
        <>逐日记录合计 {fmt(sum)} 次，周汇总采用 GA4 直接报告的区间值。</>}</p>}
    <div className={s.days}>
    {site.current.daily.map((row, i) => {
      const prior = site.previous.daily[i]?.[metric] ?? null;
      return <div key={row.date}>
        <time dateTime={row.date}>{row.date.slice(5)}</time>
        <strong>{fmt(row[metric])} <Delta value={row[metric]} prior={prior} position={metric==="position"}/></strong>
        <small>{metric==="sessions" ? "自然搜索会话" : tabLabels[metric]}</small>
        <p>上期 {fmt(prior)}</p>
      </div>;
    })}
    </div>
  </>;
}

function Detail({site, week, tab, onSelect, editorial, bulletin}: {
  site: Site; week: string; tab: ClusterTab; onSelect?: Select; editorial?: Editorial; bulletin?:BrowserOverviewView|null;
}) {
  const tabs: ClusterTab[] = [...siteMetrics(site.domain)];
  if (!site.monitor) tabs.push("plan");
  tabs.push("issues");
  const issues = siteIssues(site,editorial?.blocked);
  const snapshot=bulletin&&daySnapshot(bulletin,site.domain);
  const query = new URLSearchParams({site:site.domain,planWeek:week});
  return <section id="cluster-detail" className={s.detail} aria-label={site.name}>
    <header><div><h2>{site.name}</h2><small>{site.domain} · GA4 与 GSC · 洛杉矶时间</small></div>
      <div className={s.actions}>
        <Link href={"/library?collection=global&"+query}>全部搜索原词 <ArrowRight size={14}/></Link>
        {!site.monitor && <>
        <Link href={"/library?" + query}>总词库 <ArrowRight size={14}/></Link>
        <Link href={"/knowledge?tab=competitors&" + query}>竞品分析</Link>
        <Link href={"/knowledge?" + query}>品牌知识库</Link>
        </>}
      </div>
    </header>
    {bulletin&&snapshot&&tab!=="plan"&&tab!=="registrations"&&
      <p className={s.note}>{bulletin.cutoff} 当日快报 · 自然会话 {fmt(snapshot.sessions)} · GSC 点击 {fmt(snapshot.clicks)} · 展示 {fmt(snapshot.impressions)} · 平均位置 {fmt(snapshot.position)}。快报不计入周汇总。</p>}
    <div className={s.tabs} role="tablist" aria-label={site.name}>
      {tabs.map((id,index)=><button key={id} type="button" role="tab" id={"cluster-tab-"+id}
        aria-selected={tab===id} tabIndex={tab===id?0:-1} aria-controls={"cluster-panel-"+id}
        onClick={()=>onSelect?.(site.domain,id)}
        onKeyDown={event=>{
          const next = ({ArrowLeft:(index+tabs.length-1)%tabs.length, ArrowRight:(index+1)%tabs.length,
            Home:0, End:tabs.length-1} as Record<string,number>)[event.key];
          if (next===undefined) return;
          event.preventDefault();
          onSelect?.(site.domain,tabs[next]);
          document.getElementById("cluster-tab-"+tabs[next])?.focus();
        }}>
        <span>{tabLabels[id]}</span>
        <strong>{id==="issues" ? issues.length : id==="plan" ? <Progress site={site} editorial={editorial}/> :
          <MetricValue site={site} metric={id}/>}</strong>
      </button>)}
    </div>
    {tabs.map(id=><div key={id} role="tabpanel" id={"cluster-panel-"+id} aria-labelledby={"cluster-tab-"+id} hidden={tab!==id}>
      {tab===id && (id==="issues" ? <Issues issues={issues}/> : id==="plan" ?
        <Plan site={site} week={week} editorial={editorial}/> : <DailyMetric site={site} metric={id}/>)}
    </div>)}
    {!site.monitor && site.domain!=="flatkey.ai" && <ColdStart site={site}/>}
  </section>;
}

export function ClusterSummary({week, unified=false, expanded=false, initialSite="rackrate.org", tab="sessions", primary, onSelect}: {
  week:string; unified?:boolean; expanded?:boolean; initialSite?:string; tab?:ClusterTab; primary?:OverviewReport; onSelect?:Select;
}) {
  const {data, error, retry, pending} = useOverviewRead<ClusterWeek>("/api/seo/cluster-week?planWeek=" + encodeURIComponent(week));
  const rows: Site[] = [...(data?.sites||[])].sort((a,b)=>Number(a.monitor)-Number(b.monitor));
  if (primary) rows.unshift(flatkeyRow(primary));
  const cutoff=data?.interval?.current.end;
  const [selectedDay,setSelectedDay]=useState<string|null>(null);
  const [daily,setDaily]=useState(true);
  const focusSwitch=useRef(false);
  useLayoutEffect(()=>{
    if(!focusSwitch.current)return;
    focusSwitch.current=false;
    document.querySelector<HTMLButtonElement>('[aria-label="站点统计范围"] button[aria-pressed="true"]')?.focus({preventScroll:true});
  },[daily]);
  const current=unified&&week===primary?.window.current;
  const browserCandidate=primary?.browserOverview ? browserForDisplay(primary.browserOverview,{start:primary.window?.trafficStart??week,end:primary.window?.trafficEnd??displayWeekEnd(week)}) : null;
  const browser=browserCandidate&&browserCandidate.cutoff===cutoff?browserCandidate:null;
  const fresh=!expanded&&selectedDay===cutoff?browser:null;
  const snapshots=fresh?rows.map(s=>daySnapshot(fresh,s.domain)):null;
  const latest=rows.map(site=>site.current.daily.find(day=>day.date===cutoff));
  const sessionsReady=latest.filter(day=>day?.sessions!=null).length;
  const searchReady=latest.filter(day=>day?.impressions!=null && day.clicks!=null).length;
  const report=primary?.research;
  const preview=report && report.cutoff===cutoff && report.day===primary?.window.today
    ? report.daily.filter(row=>!expanded || row.site===initialSite) : [];
  const title=expanded ? (primary ? "六站表现" : "五站表现") : primary ? "六站 SEO 成果" : "集群站点";
  // Both requests settle independently. Never display a different site while the selected one loads.
  const focus = rows.find(site=>site.domain===initialSite) ??
    (initialSite==="flatkey.ai" ? undefined : data?.sites.find(site=>!site.monitor));
  const selector=current&&<ObservationSwitch label="站点统计范围" current="单日观测" prior="周汇总" showCurrent={daily} onChange={value=>{focusSwitch.current=value!==daily;setDaily(value)}}/>;
  if(current&&daily)return <NativeSessions week={week} selector={selector}/>;
  return <section className={s.section} aria-busy={pending}>
    <header><h2>{unified?"站点表现":title}</h2>
      {selector}
      {!unified&&fresh&&snapshots?<small>GA4 会话 {snapshots.filter(x=>x.sessions!==null).length}/6 · GSC {snapshots.filter(x=>x.clicks!==null).length}/6</small>:
        !unified && cutoff && rows.length===6 && <small>{data?.interval?.current.end!==cutoff && cutoff+" · "}GA4 会话 {sessionsReady}/6 · GSC {searchReady}/6</small>}
    </header>
    {error && <p role="alert">{error} <button type="button" onClick={retry}>重新加载</button></p>}
    {!data && pending && <p role="status">正在读取各站流量…</p>}
    {(data||primary)&&<>
      {!unified&&!expanded&&browser&&<ObservationSwitch label="六站数据时间范围" showCurrent={!!fresh} onChange={value=>setSelectedDay(value?browser.cutoff:null)}
        current={browser.cutoff.slice(5).replace("-",".")+" 当日快报"} prior="周汇总"/>}
      {fresh?<p className={s.note}>单日数据仍在更新，快报不计入周汇总。GA4 与 GSC 均按洛杉矶时间统计。</p>:
        data&&<p className={s.note}>{data.interval ? <>洛杉矶时间 · 本期 {data.interval.current.start} 至 {data.interval.current.end} 对比上周同期 {data.interval.previous.start} 至 {data.interval.previous.end}</> : "本周暂无完整统计日，已保留原排期。"}</p>}
      <div className={expanded?s.cards:s.table} role="group" aria-label={unified?"站点表现":title}>
        {!expanded && <div className={s.labels}>{["站点",...trafficMetrics.map(id=>metricLabels[id]),tabLabels.plan,fresh?"数据状态":labels.error].map(label=><span key={label}>{label}</span>)}</div>}
        {rows.map(site=>expanded ?
          <button key={site.domain} type="button" className={s.selector}
            aria-controls="cluster-detail" aria-pressed={site.domain===focus?.domain}
            onClick={()=>onSelect?.(site.domain,clusterTab(tab,site.domain,site.monitor))}>
            <b>{site.name}</b><small>{site.domain}</small>
          </button> :
          <OverviewRow key={site.domain} latest={fresh} site={site} week={week} editorial={site.domain==="flatkey.ai" ? primary?.editorial : undefined}/>
        )}
      </div>
      {!unified&&!fresh&&!!preview.length && <details className={s.preview}>
        <summary>{cutoff} · GSC 当日快报（待核，周汇总仅采用已核数据）</summary>
        <table>
          <thead><tr><th scope="col">站点</th><th scope="col">点击</th><th scope="col">展示</th><th scope="col">平均位置</th></tr></thead>
          <tbody>{preview.map(row=><tr key={row.site}>
            <th scope="row">{rows.find(site=>site.domain===row.site)?.name??row.site}</th>
            <td>{fmt(row.clicks)}</td><td>{fmt(row.impressions)}</td><td>{fmt(row.position)}</td>
          </tr>)}</tbody>
        </table>
      </details>}
      <details className={s.note}><summary>统计口径说明</summary>按洛杉矶时间统计。RackRate 和 ModelFit 只展示按小时对齐的会话。{!fresh&&data?.provisional&&"含日内数据。"}缺项显示 —。内容进度显示预留名额与当周配额，候补不占名额。</details>
      {expanded && focus && <Detail site={focus} week={week} bulletin={browser} tab={clusterTab(tab,focus.domain,focus.monitor)}
        onSelect={onSelect} editorial={focus.domain==="flatkey.ai" ? primary?.editorial : undefined}/>}
      {expanded && data && <ClusterColdStart review={data.channelReview}/>}
    </>}
  </section>;
}

export function ClusterDashboard({period}: {period:OverviewPeriod}) {
  const params = useSearchParams();
  const site = params.get("site") || "rackrate.org";
  const tab = clusterTab(params.get("tab"),site,site==="mochichatbot.com" || site==="jev-llm.com");
  const {data:primary,error,retry,pending} = useOverviewRead<OverviewReport>("/api/seo/library-overview?planWeek="+period.start);
  // Next synchronizes native history with useSearchParams without a server round-trip.
  const select: Select = (domain,id) => {
    if (site!==domain || tab!==id) window.history.pushState(null,"",clusterHref(period.start,domain,id));
  };
  return <main className={overview.root}>
    <PageHeader active="clusters" planWeek={period.start}/>
    <div className={overview.title}><h1>站点详情</h1><Weeks period={period} path="/clusters" site={site} tab={tab}/></div>
    {error && <p role="alert">Flatkey · {error} <button type="button" onClick={retry}>重新加载</button></p>}
    {!primary && pending && site==="flatkey.ai" && <p role="status">Flatkey · {labels.loading}</p>}
    <ClusterSummary week={period.start} expanded initialSite={site} tab={tab} primary={primary??undefined} onSelect={select}/>
  </main>;
}
