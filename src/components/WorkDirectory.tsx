"use client";
import {PublisherReply} from "./PublisherReply";
import {BacklinkTabs, FlowNote, PriceReview} from "./BacklinkFlow";
import {BacklinkStats, type WithOutreach} from "./BacklinkStats";
import {flowTabs} from "@/lib/backlink-flow";
import {editorialLabels as copy} from "@/lib/editorial-labels";

import {useEffect, useMemo, useRef, useState} from "react";
import {useSearchParams} from "next/navigation";
import {ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, Filter, Search, X} from "lucide-react";
import type {DirectoryData, DirectoryRow} from "@/lib/work-directory";
import {actionStages, taskChannel, taskTypes, directoryRecord, directoryUrl, directoryView, market, productionLabels, stageLabels, stageOf, targetLabel, type PlanRow} from "@/lib/directory-view";
import {firstWeek} from "@/lib/weekly-board";
import {competitorQuery} from "@/lib/competitor-view";
import {shiftDay} from "@/lib/seo-date-range";
import {PageHeader} from "./PageHeader";
import {DirectorySelect} from "./DirectorySelect";
import {KeywordSchedule} from "./KeywordSchedule";
import {FolderRow, fmt, Modal, StageTabs} from "./LibraryControls";
import Link from "./AppLink";
import {SeoAnchor} from "./SeoAnchor";
import s from "./KeywordLibrary.module.css";
import d from "./WorkDirectory.module.css";
import { TaskBadge, ChannelPicker, EditorialCounts, WeeklyPositions, planHref } from "./EditorialMarker";
import { loopLabels as l } from "@/lib/loop-labels";
import { channel } from "../../scripts/lib/flatkey-signals.cjs";
import { seoToday,workWeekDateRange } from "@/lib/seo-date-range";

type View=DirectoryData["view"];
const pageSize=25;
const gapLabels={
  query:"原始查询词",language:"查询词语言",target:"目标页面",
  proof:"编辑证据",cms:"原始 CMS ID 与版本",owned:"自有 TopicMap 条目",
};
const clearFrom=(depth:number)=>({term:"",target:"",...Object.fromEntries(Array.from({length:5-depth},(_,i)=>["dir"+(i+depth),""]))});
const reset={...clearFrom(0),stage:"",search:"",channel:"",record:"",writing:"",when:""};
function navigateDirectory(delta:Record<string,string>,replace=false,scope?:DirectoryData) {
  const url=directoryUrl(location.href,delta,scope);
  if(url.href!==location.href){
    const fromList = !replace && delta.record && !new URLSearchParams(location.search).has("record");
    history[replace?"replaceState":"pushState"](fromList?{directoryDetail:delta.record}:null,"",url);
  }
}

type SelectTerm = (country:string, term:string) => void;

function keywordHref(country:string,keyword:string,week?:string) {
  const p=new URLSearchParams({exact:"1",q:keyword});
  if(week)p.set("planWeek",week);
  else p.set("mode","research");
  if(!["?","GLOBAL"].includes(country))p.set("country",country);
  return "/library?"+p;
}

function replyLabel(r:DirectoryRow) {
  if(r.reply==="human")return "人工回复";
  if(r.reply==="auto")return "自动回复";
  if(r.statusCode==="unconfirmed"||r.statusCode==="uncertain"||r.statusCode==="limited")return r.status;
  if(!r.contactDate&&r.statusGroup==="pending")return "暂无联系记录";
  if(r.statusCode==="contacted")return "待回复";
  if(r.statusCode==="bounced")return "邮件退回";
  return "无回复记录";
}

function LinkProgress({r}:{r:DirectoryRow}){
  const dates=[
    ["首次记录",r.original], ["联系或投稿",r.lastAttempt??r.contactDate], ["最近跟进",r.followUpDate],
    ["最近回访",r.checkDate], [r.done?"验收上线":"历史上线记录",r.publishedDate], ["下次跟进",r.nextCheck],
  ].filter(([,date])=>date);
  return <>
    {r.flow&&<FlowNote value={r.flow}/>}
    <dl className={d.progress}>
      <div><dt>台账记录</dt><dd><span className={s.status+" "+d.badge} data-group={r.statusGroup}>{r.statusCode==="live"&&!r.done?"历史上线记录":r.status}</span>
        {r.statusReason&&<small>{r.statusReason}</small>}</dd></div>
      <div><dt>回复情况</dt><dd><strong data-reply={r.reply}>{replyLabel(r)}</strong>
        {r.replyDate&&<small>{r.replyDate}</small>}
        {r.replySummary&&<small>{r.replySummary}</small>}</dd></div>
      {dates.map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}
        {key==="最近回访"&&r.checkResult&&<small>{r.checkResult}</small>}</dd></div>)}
    </dl>
    {r.reply&&r.reply!=="none"&&<PublisherReply value={r.replyDetails}/>}
    {r.history?.length?<><h3>最近记录</h3><ol className={d.timeline}>
      {r.history.map((event,index)=><li key={index}><time dateTime={event.date}>{event.date}</time>{event.label}</li>)}
    </ol></>:null}
  </>;
}

type ReviewProps={busy:boolean;version:number;save:(change:Record<string,unknown>)=>Promise<void>};
function NextStep({row}:{row:DirectoryRow}){
  if(row.done||row.archived||(!row.gaps?.length&&!row.statusReason))return null;
  return <div className={d.next}>
    {row.gaps?.length?<p>缺失证据 · {row.gaps.map(key=>gapLabels[key]).join("、")}</p>:null}
    <p>下一步 · {row.statusReason||"核实"+gapLabels[row.gaps![0]]}</p>
  </div>;
}

function Detail({r,work,selectTerm,week,review}:{r:PlanRow;work:boolean;selectTerm:SelectTerm;week:string;review?:ReviewProps}){
  const peers=competitorQuery({site:"flatkey.ai",country:r.country,q:r.keyword||"",
    planWeek:r.executionWeek||week,record:work?r.id:undefined});
  const primary=r.associations?.[0]??r;
  const related=work ? r.keywords.map(keyword=>({country:r.country,keyword})) :
    r.associations?.filter(a=>a.keyword)??r.keywords.map(keyword=>({country:r.country,keyword}));
  const links=[["来源页面",r.source],["被引用排名页",r.sourceEvidence?.rankedPage],
    ["渠道规则",r.sourceEvidence?.policy],[!r.done?"历史链接":"已验收链接",r.publishedUrl],["目标页面",r.url]] as const;
  return <div className={s.more}>
    <h2 dir="auto">{r.name}</h2>
    <div className={s.byline}>{market(primary.country)} · {primary.business}{!work&&" · "+r.action}</div>
    {work?<><div className={s.info}>{r.productionStage?productionLabels[r.productionStage]:r.status} · {r.topic}{r.intent!==r.topic&&" › "+r.intent}</div>
      {r.productionStage==="made" && r.verification && !r.done && <p>{r.status}</p>}
      <TaskBadge row={r} detail/>
      <NextStep row={r}/>
      {r.editorial&&!r.keyword&&<p>{copy.notQuery}</p>}
      {r.verification&&!r.editorial&&<p>复核任务单独统计，不占新稿或重写名额。</p>}
      <p>原词语言 {r.queryLanguage&&r.queryLanguage!=="unknown"?r.queryLanguage:"待核"} · 页面语言 {r.locale||"待核"}</p>
      {r.original&&<p>原定日期 {r.original}{r.carried?" · 顺延至 "+r.date:""}</p>}</>:<LinkProgress r={r}/>}
    {!work&&r.sourceEvidence?.period&&<p>{r.sourceEvidence.period} · 自然排名第 {r.sourceEvidence.position} 位</p>}
    {!work&&r.flow&&review&&<PriceReview key={JSON.stringify([review.version,r.id,r.replyDetails?.receivedAt,r.flow.price])} id={r.id} flow={r.flow} reply={r.replyDetails} {...review}/>}
    <h3>关联原词</h3>
    {related.length?related.map(({country,keyword},index)=><div key={index} className={d.related}>
      {work?<Link href={keywordHref(country,keyword,r.executionWeek)} dir="auto" prefetch={false}>{keyword} <ArrowUpRight size={13}/></Link>:
        <><button dir="auto" title="查看这个原词的全部外链" onClick={()=>selectTerm(country,keyword)}>{keyword}</button>
          <Link href={keywordHref(country,keyword)} prefetch={false}>查词库 <ArrowUpRight size={13}/></Link></>}
    </div>):<p>未绑定原词</p>}
    {!work&&r.associations?.filter(a=>a.targetUrl).map(a=><div className={s.binding} key={JSON.stringify(a)}>
      <small>{market(a.country)} · {a.keyword}</small>
      {[a.sourceUrl,a.rankedPage,a.targetUrl].map((url,i)=>url&&<SeoAnchor key={i} href={url} target="_blank" rel="noreferrer">
        {url} <ArrowUpRight size={13}/></SeoAnchor>)}
    </div>)}
    {links.map(([title,url])=>url&&<div className={s.binding} key={title}>
      <small>{title!=="目标页面"?title:r.cancelledTarget?"原定目标页":r.historicalTarget?"历史目标页 · 暂停新增":r.plannedTarget?"计划页 · 尚未验收":title}</small>
      {title==="目标页面"&&(r.plannedTarget||r.cancelledTarget)?<code>{url}</code>:
        <SeoAnchor href={url} target="_blank" rel="noreferrer">{url} <ArrowUpRight size={13}/></SeoAnchor>}
    </div>)}
    <div className={s.actions}><Link href={"/competitors?"+peers}>{l.competitors} ↗</Link></div>
    {r.href&&<div className={s.actions}><Link href={r.href} prefetch={false}>打开原记录 <ArrowUpRight size={15}/></Link></div>}
  </div>;
}

function Target({url}:{url?:string}) {
  if(!url)return <>—</>;
  const target=new URL(url);
  return <SeoAnchor href={url} target="_blank" rel="noreferrer" title={url} onClick={e=>e.stopPropagation()}>
    {target.pathname==="/"?target.hostname:target.pathname} <ArrowUpRight size={12}/>
  </SeoAnchor>;
}

function Rows({work,rows,open,selectTerm,research}:{
  work:boolean; rows:PlanRow[]; open:(r:DirectoryRow)=>void; selectTerm:SelectTerm; research:boolean;
}) {
  if (research) return <table className={d.research}>
    <thead><tr>
      <th scope="col">工作内容</th><th scope="col">下一步</th><th scope="col">详情</th>
    </tr></thead>
    <tbody>{rows.map(row => {
      const type = taskChannel(row);
      return <tr key={row.id} onClick={() => open(row)}>
        <td>
          <button type="button" dir="auto" onClick={event => { event.stopPropagation(); open(row); }}>{row.name}</button>
          <small>{market(row.country)} · {type ? taskTypes[type] : row.action}</small>
        </td>
        <td>{row.gaps?.length ? "核实" + gapLabels[row.gaps[0]] : row.statusReason || productionLabels.pending}</td>
        <td><ChevronRight size={17} aria-hidden/></td>
      </tr>;
    })}</tbody>
  </table>;
  const headers=work?["工作内容","关键词","国家与业务","计划日期","状态"]:
    ["来源网站","关键词","外链状态","回复情况","目标页面"];
  return <table className={d.rows} data-view={work?"work":"backlinks"}>
    <thead><tr>{headers.map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{rows.map(r=>{
      const src=r.matchedAssociation?.sourceUrl||r.publishedUrl||r.source;
      const shown=r.productionStage?productionLabels[r.productionStage]:!work&&r.flow?.bucket?flowTabs[r.flow.bucket]:r.status;
      const status=<button className={s.status+" "+d.badge} data-stage={work?r.productionStage??stageOf(r):undefined}
        data-group={r.flow?.bucket==="returned"?"exception":r.flow?.bucket==="quote"?"verify":r.statusGroup}
        aria-label={r.name+" · "+shown+"，查看详情"}
        onClick={e=>{e.stopPropagation();open(r)}}>{shown}<ChevronRight aria-hidden="true" size={13}/></button>;
      return <tr key={r.id} onClick={()=>open(r)}>
        <td><button className={d.name} dir="auto" onClick={event=>{event.stopPropagation();open(r)}}>{r.name}</button>
          {work&&<TaskBadge row={r}/>}
          {(!work||r.articleType)&&<small>{work?r.articleType:market(r.country)+" · "+r.business}</small>}
          {work&&<NextStep row={r}/>}
          {!work&&r.carried&&<small>{l.carried} · {r.original}</small>}
          {!work&&src&&<small className={d.domain}><SeoAnchor href={src} target="_blank" rel="noopener noreferrer"
            onClick={e=>e.stopPropagation()}>{new URL(src).hostname} <ArrowUpRight size={12}/></SeoAnchor></small>}
          {!work&&<small>质量 {!r.matchedAssociation&&r.qualityScore!==undefined?r.qualityScore+"/100":"待核"}</small>}</td>
        <td data-name="关键词">{work||!r.keyword?<span dir="auto">{r.keyword||"未绑定原词"}</span>:
          <button dir="auto" className={d.term} title="查看这个原词的全部外链"
            onClick={e=>{e.stopPropagation();selectTerm(r.country,r.keyword)}}>{r.keyword}</button>}
          {work?<small>{r.queryLanguage&&r.queryLanguage!=="unknown"?"原词 "+r.queryLanguage:"原词语种待核"}{r.locale&&r.locale!=="待核"&&" · 页面 "+r.locale}{r.intent!==r.articleType&&" · "+r.intent}</small>:r.keywords.length>1&&<small>另有 {r.keywords.length-1} 个原词</small>}</td>
        {work?<><td>{market(r.country)}<small>{r.business}</small></td>
          <td>{!r.productionStage&&r.status===copy.research?"—":r.date||"未排期"}{r.carried&&<small>从 {r.original} 顺延</small>}</td>
          <td>{status}</td></>:<>
          <td>{status}
            {r.flow&&<small>{r.flow.failure?r.flow.step+" · ":""}{r.flow.reason}{r.flow.price?" · "+r.flow.price:""}</small>}
            {r.lastAttempt?<small>{r.statusCode==="submitted"?"投稿":"联系"} {r.lastAttempt}</small>:r.original&&<small>记录 {r.original}</small>}
            {r.nextCheck&&<small>下次跟进 {r.nextCheck}</small>}</td>
          <td data-name="回复情况"><button className={d.reply} data-reply={r.reply}
            onClick={e=>{e.stopPropagation();open(r)}}>{replyLabel(r)}</button>
            {r.replyDate&&<small>{r.replyDate}</small>}
            {r.replySummary&&<small>{r.replySummary}</small>}
            {r.flow?.bucket==="quote"&&!r.matchedAssociation&&<small>
              {r.quoteDecision==="decline"?"不建议跟进":r.quoteDecision==="pursue"?"值得跟进":"待补证"}</small>}</td>
          <td data-name="目标页面"><Target url={r.matchedAssociation?.targetUrl??r.url}/>{!r.matchedAssociation&&r.historicalTarget&&<small>历史目标页 · 暂停新增</small>}{!r.matchedAssociation&&r.targetHidden&&<small>参数已隐藏 · 目标页待核</small>}</td>
        </>}
      </tr>;
    })}</tbody>
  </table>;
}

function Schedule({plan,current,library,selections}:{plan:NonNullable<DirectoryData["schedule"]>;current:string;
  library:boolean;selections?:DirectoryData["keywordPlan"]}) {
  const {summary,dates,slots,start,end,toolCap}=plan;
  const toolResearch=plan.tools.filter(tool=>tool.research).length;
  const fourMarkets=slots.some(s=>s.country==="JP"&&s.lane==="regular");
  const hasJapanese=slots.some(s=>s.country==="JP");
  const targets=[["US","英语"],["ES","西语"],["BR","葡语"],["JP","日语"]].slice(0,hasJapanese?4:3);
  const scheduled = new Set(plan.scheduledIds);
  const preapproved = new Set(plan.preapprovedIds);
  const selected=new Map(selections?.rows.filter(row=>row.selection==="unbound")
    .map(row=>[[row.date,row.country,row.lane,row.index].join("/"),row]));
  const recordHref=(id:string, research=false)=>planHref(start,{stage:research?"research":"all",record:id});
  const reason = (slot:typeof slots[number]) => {
    const order=slot.order;
    if (!order || preapproved.has(order.id)) return null;
    if (order.state==="research" && !scheduled.has(order.taskId || slot.taskId || order.id)) return order.reason || (library?l.gap:copy.research);
    if (order.state==="held") return order.reason || l.held;
    if (order.state==="blocked" || !scheduled.has(order.taskId || slot.taskId || order.id)) return order.reason || copy.recheck;
    return null;
  };
  const label=(date:string)=>["周日","周一","周二","周三","周四","周五","周六"][new Date(date).getUTCDay()];
  const dayLabel=(date:string)=>date.slice(5).replace("-",".")+" "+label(date);
  if(summary.newTarget!==undefined)return <details className={d.schedule}>
    <summary>
      <b>整周</b>
      {plan.breakdown && <span>已发布 <strong>{fmt(plan.breakdown.published)}</strong></span>}
      <span className={d.expand}>每日排期与发布要求 <ChevronRight size={15}/></span>
    </summary>
    <div className={d.weekCounts}>
      {plan.breakdown?<EditorialCounts start={start} counts={plan.breakdown} separatePlan={library}/>:fourMarkets?<span>{l.unknown}</span>:<>
      <span>合格新稿 <strong>{fmt(summary.readyNew)}</strong> / {summary.newTarget}</span>
      <span>合格改写稿 <strong>{fmt(summary.readyRefresh)}</strong> / {fmt(summary.refreshTarget)}</span>
      </>}
      {!library&&<Link href={planHref(start,{stage:"research"})}>{copy.research} <strong>{fmt(summary.research)}</strong></Link>}
      {!fourMarkets&&!plan.breakdown&&<span>{l.rapid_hotspot} <strong>{slots.filter(s=>s.order?.story?.kind==="rapid_hotspot" && scheduled.has(s.order.taskId||s.order.id)).length}</strong></span>}
      <span>新工具 <strong>{plan.tools.length-toolResearch}</strong> / {toolCap}{toolResearch>0&&<> · {library?productionLabels.pending:l.research} {toolResearch}</>}</span>
    </div>
    <div>
      <details><summary>{copy.release}</summary>
      <p>{l.historyNote} {fourMarkets?copy.daily:!hasJapanese&&copy.legacyDaily} {copy.releaseScope}</p>
      <p>全站每周最多新增 2 个独立工具。每个项目工作日各轮合计最多制作 1 个工具的 1 种语言页面，其他语种分批完成。多语种研究和监测照常进行。</p>
      </details>
      <table className={d.calendar} aria-label={hasJapanese?"四语每日制稿排期":"三语每日制稿排期"}>
        <thead><tr><th>工作日</th>{targets.map(([code,name])=><th key={code}>{name}</th>)}</tr></thead>
        <tbody>{dates.map(date=><tr key={date}><th scope="row">{dayLabel(date)}</th>
          {targets.map(([country,language])=><td key={country}>
            {slots.filter(i=>i.country===country&&i.date===date).map(i=>{
              const id=i.order?.taskId||i.taskId||i.order?.id;
              if(id&&plan.cancelledIds?.includes(id))return <span key={i.index}>用户已取消</span>;
              const selection=selected.get([date,country,i.lane,i.index].join("/"));
              if(library&&selection)return <Link key={i.index} prefetch={false}
                href={keywordHref(country,selection.keyword,start)} title={selection.keyword}>
                {selection.lane==="extra"?l.planned_hotspot:l[selection.lane]} · {selection.existingContent?productionLabels.made:productionLabels.pending} <ArrowUpRight size={11}/></Link>;
              if(library&&id&&i.order?.keyword?.trim()&&!i.gpuDeferred){
                const delivered=plan.deliveredOrderIds?.includes(i.order.id);
                const draft=i.order.state==="held" && i.order.draftHash;
                const href=draft&&!delivered?planHref(start,{stage:"check",record:id}):recordHref(id);
                return <Link key={i.index} prefetch={false} href={href} title={i.order.title}>
                  {l[channel(i.order)]} · {draft||delivered?productionLabels.made:productionLabels.pending} <ArrowUpRight size={11}/></Link>;
              }
              if(id&&preapproved.has(id))return <Link key={i.index} prefetch={false} href={planHref(start,{stage:"preapproved",record:id})}
                title={i.order?.title}>{i.kind==="refresh"?l.refresh:l.planned_hotspot} · {l.preapproved} <ArrowUpRight size={11}/></Link>;
              if(id&&plan.breakdown&&!scheduled.has(id)&&i.order?.state==="held")return <Link key={i.index} prefetch={false}
                href={planHref(start,{stage:"check",record:id})} title={i.order.title}>{l[channel(i.order)]} · {l.approval} <ArrowUpRight size={11}/></Link>;
              if(plan.breakdown && i.lane!=="rapid" && !id)return <span key={i.index}>
                {i.lane==="regular"?l.regular:i.lane==="refresh"?l.refresh:l.planned_hotspot} · 空位</span>;
              if (!id || !scheduled.has(id)) return null;
              const kind=i.gpuDeferred?"GPU · 暂缓":i.order?l[channel(i.order)]:i.lane==="regular"?"常规":i.lane==="extra"?"热点 "+i.index:"重写 "+((i.index||0)-2);
              return id?<Link key={i.index} data-lane={i.order?channel(i.order):i.lane} prefetch={false} href={recordHref(id)}
                title={i.order?.title} aria-label={[dayLabel(date),language,kind,reason(i),i.order?.title].filter(Boolean).join(" ")}>
                {kind}{reason(i)&&<> · {library?productionLabels.pending:i.order?.state==="research"?copy.research:i.order?.state==="held"?l.held:copy.recheck}</>} <ArrowUpRight size={11}/></Link>:<span key={i.index}>{kind} 待补</span>;
            })}
            {!plan.breakdown&&!slots.some(i=>i.country===country&&i.date===date&&scheduled.has(i.order?.taskId||i.taskId||i.order?.id||"")) && "—"}
          </td>)}</tr>)}</tbody>
      </table>
      {!!summary.superseded && <p>{copy.cancelled} {summary.superseded}</p>}
      {slots.some(slot=>reason(slot)) && <details><summary>{library?l.reason:copy.research+" · "+l.held+" · "+copy.recheck}</summary>
        {slots.filter(slot=>reason(slot)).map(slot=><p key={slot.order!.id}>
          {slot.order!.state==="research" ? <Link href={recordHref(slot.order!.taskId||slot.order!.id,true)}>{slot.order!.title}</Link> : slot.order!.title} · {reason(slot)}
        </p>)}
      </details>}
      {plan.tools.filter(tool=>!tool.research).map(tool=><p key={tool.id}><strong>新工具</strong>{tool.research&&<> · {l.research}</>} · {dayLabel(tool.date)} · <Link prefetch={false}
        href={recordHref(tool.id)}><bdi>{tool.keyword}</bdi> <ArrowUpRight size={12}/></Link></p>)}
    </div>
  </details>;
  return <details className={d.schedule}>
    <summary>
      <b>{start===current?"当前周":"所选周"}排期</b>
      <span>新稿 <strong>{summary.new}</strong> / {summary.perKind}</span>
      <span>重写 <strong>{summary.refresh}</strong> / {summary.perKind}</span>
      <span>新工具 <strong>{summary.tool}</strong> / {toolCap}</span>
      <span className={d.draft}>历史排期</span>
      <span className={d.expand}>每日安排 <ChevronRight size={15}/></span>
    </summary>
    <div>
      <p>{start} 至 {end} · 项目周。每个工作日每种语言各 1 篇新稿、最多 1 篇重写，热点和加推共用名额。新工具全站每周最多 2 个。</p>
      <table aria-label={fourMarkets?"四语每日制稿排期":"三语每日制稿排期"}><thead><tr><th>工作日</th>{targets.map(([code,name])=><th key={code}>{name}</th>)}</tr></thead>
        <tbody>{dates.map(date=><tr key={date}><th scope="row">{dayLabel(date)}</th>
          {targets.map(([country,language])=><td key={country}>{slots.filter(i=>i.country===country&&i.date===date).map(i=>{
            const kind=i.kind==="new"?"新稿":"重写";
            if(i.taskId&&plan.cancelledIds?.includes(i.taskId))return <span key={kind}>用户已取消</span>;
            return i.taskId?<Link key={kind} prefetch={false} href={recordHref(i.taskId)}
              aria-label={dayLabel(date)+" "+language+" "+kind}>
              {kind} <ArrowUpRight size={12}/></Link>:<span key={kind}>{kind}待补</span>;
          })}</td>)}
        </tr>)}</tbody>
      </table>
      {plan.tools?.map(tool=><p key={tool.id}><strong>新工具</strong> · {dayLabel(tool.date)} · <Link prefetch={false}
        href={recordHref(tool.id)}><bdi>{tool.keyword}</bdi> <ArrowUpRight size={12}/></Link></p>)}
      <p>空缺 {summary.perKind-summary.new} 篇新稿、{summary.perKind-summary.refresh} 篇重写。复核任务单列。
        {summary.earlier>0&&<>已提前完成的 {summary.earlier} 项不占本周名额。</>}
        {summary.reserve>0&&<>{summary.reserve} 项候补按原单顺延。</>}</p>
    </div>
  </details>;
}

function Content({data,query,review}:{data:DirectoryData;query:string;review?:ReviewProps}) {
  const [drawer,show]=useState(false);
  const p=new URLSearchParams(query);
  const work=data.view==="work";
  const update=(delta:Record<string,string>,replace=false)=>navigateDirectory(delta,replace,data);
  const selectTerm:SelectTerm=(country,term)=>update({...reset,dir0:country,term,index:""});
  const {path,tree,counts,active,rows,total,writing,today,available,current,channelItems}=useMemo(()=>directoryView(data,new URLSearchParams(query)),[data,query]);
  const searchInput=useRef<HTMLInputElement>(null);
  const pages=Math.max(1,Math.ceil(rows.length/pageSize));
  const page=Math.min(pages,Math.max(1,Math.floor(Number(p.get("index")))||1));
  const selected=directoryRecord(rows,p.get("record"),work);
  const root=work?"全部工作":"全部外链";
  const label=work?"工作目录":"外链目录";
  const term=!work&&p.get("term");
  const target=!work&&p.get("target");
  const plan=work&&p.get("view")==="plan";
  const labels:Record<string,string>={...stageLabels(true),...actionStages,all:l.all+"状态",research:plan?"缺失证据":copy.research};
  const choices:Record<string,string>=plan?{...productionLabels}:labels;
  if(plan && (active==="research" || Object.hasOwn(actionStages,active)))choices[active]=labels[active];
  const stages=Object.fromEntries(Object.entries(choices).filter(([key])=>
    ["all","pending","made",active].includes(key)||counts[key]>0));
  function folders(depth:number):React.ReactNode {
    const last=depth===tree.length-1;
    return <ul>{tree[depth].map(folder=>{
      const current=path[depth]?.key===folder.key;
      return <li key={folder.key}>
        <FolderRow depth={depth} selected={current} last={last} title={folder.title} total={folder.total}
          onChoose={()=>{
            update({...clearFrom(depth),["dir"+depth]:current?"":folder.key});
            if(last)show(false);
          }}/>
        {current&&!last&&folders(depth+1)}
      </li>;
    })}</ul>;
  }
  const resetFilters={...reset,...(active==="research"||active==="preapproved"||Object.hasOwn(actionStages,active)?{stage:active}:{}),...(writing?{writing,when:p.get("when")||""}:{})};
  const directory=<div className={s.tree}>
    <div className={s.treeHead}><b>{work&&p.get("view")!=="plan"?"国家与工作":"国家与业务"}</b><button onClick={()=>update(resetFilters)}>重置</button></div>
    <button className={s.rootButton} aria-pressed={!path.length} onClick={()=>update(clearFrom(0))}>
      <span>{root}</span><small>{fmt(total)}</small>
    </button>
    <div className={s.dirList}>{folders(0)}</div>
    {drawer&&<button className={s.apply} onClick={()=>show(false)}>查看 {fmt(rows.length)} 条记录</button>}
  </div>;
  const focusedList=work && p.get("view")==="plan" && !writing &&
    (active==="research" || Object.hasOwn(actionStages,active));
  const placeholder=work?"搜索任务或关键词":"搜索来源、关键词或目标页";
  return <>
    {work&&!writing&&<ChannelPicker items={channelItems} value={p.get("channel")||""}
      onChange={channel=>update({channel,stage:active,record:""})}/>}
    <div className={focusedList ? d.focused : s.layout}>
    {!focusedList && <aside className={s.side} aria-label={label}>{directory}</aside>}
    <section className={s.panel}>
      {writing?<div className={d.scope}>
        {current&&<button type="button" aria-pressed={today} onClick={()=>update({...reset,writing})}>今日可执行</button>}
        <button type="button" aria-pressed={!today} onClick={()=>update({...reset,writing,when:"week"})}>{current?"本周可写":"所选周"}</button>
        <Link href={planHref(data.planWeek,{stage:"pending"})}>{productionLabels.pending}</Link>
        <Link href={planHref(data.planWeek)}>查看排期</Link>
      </div> : !work && <BacklinkTabs active={active} counts={counts}
        change={stage=>update({stage:stage==="all"?"":stage})}/>}
      {work && !writing && !focusedList && <StageTabs label="任务状态" choices={stages}
        active={plan&&!Object.hasOwn(choices,active)?"pending":active} counts={counts} change={stage=>update({stage})}/>}
      <div className={s.toolsRow}>
        <div className={s.crumbs}>
          <button className={focusedList ? undefined : s.mobile} onClick={()=>show(true)}><Filter size={15}/>目录</button>
          {focusedList && <DirectorySelect label="任务状态" value={active}
            options={Object.entries(stages).map(([value,label])=>({value,label:label+" · "+fmt(counts[value])}))}
            onChange={stage=>update({stage,record:""})}/>}
          {!focusedList && !path.length && <b>{root}</b>}
          {path.map((part,i)=><button key={i} onClick={()=>update(clearFrom(i))}>{part.title}<X size={12}/></button>)}
          {target&&<button title="清除目标页筛选" className={d.chip} onClick={()=>update({target:""})}><bdi>{targetLabel(target)}</bdi><X size={12}/></button>}
          {term&&<button title="清除原词筛选" className={d.chip} onClick={()=>update({term:""})}><bdi>{term}</bdi><X size={12}/></button>}
          {!work&&!Object.hasOwn(flowTabs,active)&&<button className={d.chip} onClick={()=>update({stage:""})}>{stageLabels(false)[active]}<X size={12}/></button>}
        </div>
        <div className={s.filters}>
          <label><Search size={16}/><input ref={searchInput} className={d.directorySearch} aria-label={placeholder} type="search" placeholder={placeholder} maxLength={500}
            value={p.get("search")||""} onChange={event=>update({search:event.target.value},true)}/>
            {p.get("search")&&<button type="button" className={d.clear} aria-label="清除搜索" onClick={()=>{
              update({search:"",record:""},true);
              searchInput.current?.focus();
            }}><X size={16}/></button>}
          </label>
        </div>
      </div>
      {work&&p.get("record")&&!selected&&<p role="status" className={s.warning}>当前周次和筛选条件下，无法唯一匹配这条原单。</p>}
      {!rows.length?<div className={s.loader} role="status">
        {work&&!plan&&!writing&&active==="pending"&&data.schedule&&!path.length&&!p.get("search")?
          <>本周无可执行的工单。 <Link href={planHref(data.planWeek,{stage:"research"})}>查看待核实调研</Link></>:
        writing&&!available?"本周可写数据不可用":writing&&!path.length&&!p.get("search")&&!p.get("channel")
          ? today?"今日无可执行的博客工单":"本周无可写的博客工单" : <>没有符合条件的记录。
          <button className={s.textLink} onClick={()=>update(resetFilters)}>重置筛选</button></>}
        </div>:
        <Rows work={work} research={focusedList && active==="research"} open={r=>update({record:r.id})}
          selectTerm={selectTerm} rows={rows.slice((page-1)*pageSize,page*pageSize)}/>}
      {(!writing||available)&&<div className={s.footer}><span role="status">{p.get("search")||path.length?"筛选结果 · ":""}{fmt(rows.length)} 条记录</span>
        {pages>1&&<div className={s.pager}>
          <button aria-label="上一页" disabled={page<=1} onClick={()=>update({index:String(page-1)})}><ChevronLeft size={16}/></button>
          {page} / {pages}
          <button aria-label="下一页" disabled={page>=pages} onClick={()=>update({index:String(page+1)})}><ChevronRight size={16}/></button>
        </div>}
      </div>}
    </section>
    {drawer&&<Modal label={label} close={()=>show(false)}>{directory}</Modal>}
    {selected&&<Modal label={work?"任务详情":"外链详情"} wide close={()=>{
      if(review?.busy)return;
      if(history.state?.directoryDetail===p.get("record"))history.back();
      else update({record:""},true);
    }}>
      <Detail r={selected} work={work} selectTerm={selectTerm} week={data.planWeek} review={review}/>
    </Modal>}
    </div>
  </>;
}

export function WorkDirectory({view,planWeek,library=false}:{view:View;planWeek?:string;library?:boolean}){
  const search=useSearchParams();
  const work=view==="work";
  const selectedType=work?search.get("channel"):null;
  const writing=work&&library&&["new","refresh"].includes(search.get("writing")||"")?search.get("writing"):null;
  const stage=library ? search.get("stage") : null;
  const focus=stage==="research" ? "缺失证据" : stage==="approval" || stage==="today" ? actionStages[stage] : null;
  const title=writing==="new"?"可写新稿":writing==="refresh"?"可改写稿件":focus ?? (
    selectedType && Object.hasOwn(taskTypes,selectedType) ? taskTypes[selectedType as keyof typeof taskTypes] : null);
  const direct=["record","term","target","search","dir0"].some(k=>search.has(k));
  const week=search.get("planWeek")||planWeek||(!library&&(work||direct)?"all":workWeekDateRange(seoToday()).start);
  const [data,setData]=useState<WithOutreach<DirectoryData>|null>(null);
  const [error,setError]=useState(""), [retry,refresh]=useState(0);
  const [busy,setBusy]=useState(false), [notice,setNotice]=useState("");
  const saving=useRef(false);
  const url="/api/seo/work-directory?"+new URLSearchParams({view,planWeek:week});
  useEffect(()=>{
    const controller=new AbortController();
    fetch(url,{signal:controller.signal,credentials:"same-origin",cache:"no-store"}).then(async res=>{
      if(!res.ok)throw Error();
      const result:DirectoryData=await res.json();
      if(!controller.signal.aborted){setData(result);setError("");}
    }).catch(()=>{if(!controller.signal.aborted)setError(url)});
    return ()=>controller.abort();
  },[url,retry]);
  const ready=data?.planWeek===week&&data?.view===view;
  async function savePrice(change:Record<string,unknown>){
    if(work||!ready||!data?.ledgerVersion||saving.current||change.action!=="reviewPrice")return;
    saving.current=true;setBusy(true);setNotice("");
    const original=location.href;
    try {
      const response=await fetch("/api/seo/backlinks?compact=1",{method:"POST",credentials:"same-origin",
        cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({version:data.ledgerVersion,change})}).catch(()=>null);
      const readback=await fetch(url,{credentials:"same-origin",cache:"no-store"});
      if(!readback.ok)throw Error();
      const latest:DirectoryData=await readback.json();
      const reviewed=latest.rows.find(row=>row.id===change.id)?.reviewedPrice;
      if((!response||response.ok)&&latest.planWeek===week&&latest.view===view&&
        latest.ledgerVersion===data.ledgerVersion+1&&reviewed&&reviewed.choice===change.decision&&
        reviewed.quote===change.quote&&reviewed.receivedAt===change.receivedAt){
        setNotice("金额审核已记录。未发送邮件或付款。");
      }else setNotice(response?.status===409?"台账已更新，请核对最新报价。":"未确认审核结果，请核对最新记录。");
    }catch{setNotice("审核结果待核实。已重新读取台账，请先核对记录。")}
    finally{
      if(original===location.href)navigateDirectory({record:""},true,data);
      setData(null);refresh(n=>n+1);saving.current=false;setBusy(false);
    }
  }
  return <main className={s.shell}>
    <PageHeader active={view} planWeek={week}/>
    <div className={s.canvas}>
      <header className={s.heading}>
        <div><h1>{title??(library?l.plan:work?"工作任务":"外链库")}</h1>
          <div className={s.sub}>
            {library?<Link href={/^\d{4}-\d\d-\d\d$/.test(week)?"/library?planWeek="+week:"/library"}>返回总词库</Link>:null}
            {focus && !writing && <Link href="/">返回总览</Link>}
            {focus && !writing && <Link href={planHref(week)}>查看排期</Link>}
          </div>
        </div>
        {data&&<DirectorySelect label="选择周次" value={week} icon={<CalendarDays size={16}/>} className={d.week}
          onChange={value=>navigateDirectory({...reset,planWeek:value,...(selectedType?{channel:selectedType,stage:"all"}:{}),
            ...(focus && stage && value!=="all" && value!=="past" ? {stage} : {}),
            ...(writing&&value!=="all"&&value!=="past"?{writing}:{})})}
          options={[{value:"all",label:"全部周次"},...data.menu.map(value=>({value,label:
            value==="past"?firstWeek+" 以前":(value===data.current?"当前周 · ":"")+value+" – "+
              (value.slice(0,4)===shiftDay(value,6).slice(0,4)?shiftDay(value,6).slice(5):shiftDay(value,6))}))]}/>}
      </header>
      {!work&&notice&&<p role="status" className={s.sub}>{notice}</p>}
      {error===url?<div className={s.warning} role="alert">读取失败，请重试。<button onClick={()=>{setError("");refresh(x=>x+1)}}>重试</button></div>:
        !ready?<div className={s.loader} role="status">正在读取…</div>:<>
          {data.warnings.length>0&&<p className={s.warning}>{data.warnings.join(" · ")}</p>}
          {!work&&<BacklinkStats outreach={data.outreach} rows={data.rows} week={week}/>}
          {work&&library&&search.get("view")==="plan"&&data.schedule?.start===week&&data.schedule.breakdown&&
            <WeeklyPositions counts={data.schedule.breakdown}
              selected={data.keywordPlan?.week===week?data.keywordPlan.rows.filter(r=>r.keyword.trim()).length:undefined}/>}
          {work&&library&&search.get("view")==="plan"&&!selectedType&&!writing&&!focus&&
            data.keywordPlan?.week===week&&data.keywordPlan.rows.length>0&&
            <KeywordSchedule key={week} plan={data.keywordPlan}/>}
          {work&&data.schedule&&!search.get("channel")&&!writing&&!focus&&<Schedule plan={data.schedule} current={data.current}
            library={library} selections={data.keywordPlan}/>}
          <Content data={data} query={search.toString()} review={!work&&data.ledgerVersion?{busy,save:savePrice,version:data.ledgerVersion}:undefined}/>
        </>}
    </div>
  </main>;
}
