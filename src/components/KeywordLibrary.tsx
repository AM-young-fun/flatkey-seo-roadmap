"use client";
import { observationDay, observationStamp } from "@/lib/reporting-clock";
import {useCallback, useEffect, useState} from "react";
import {clientReadCache} from "@/lib/client-read-cache";
import {useSearchParams} from "next/navigation";
import {ResearchTaskLink} from "./ResearchTaskLink";
import {competitorQuery} from "@/lib/competitor-view";
import {ArrowUpRight, CalendarDays, SlidersHorizontal, ChevronLeft, ChevronRight, CircleHelp, Filter, Search, Sparkles, TrendingUp, X} from "lucide-react";
import {useSeoRead} from "./useSeoAnalytics";
import type {LibraryPage} from "@/lib/keyword-library-view";
import { libraryFirstPage, librarySites, librarySite, libraryDirectory, restrictLibraryScope, type LibrarySite } from "@/lib/keyword-library-sites";
import type {Dimension, Measure} from "@/lib/keyword-library";
import {shift} from "@/lib/weekly-board";
import {backlinkStages, targetLabel} from "@/lib/directory-view";
import {DirectorySelect} from "./DirectorySelect";
import {PageHeader} from "./PageHeader";
import {FolderRow, Modal, StageTabs, fmt} from "./LibraryControls";
import {HeatMark} from "./HeatMark";
import {SeoAnchor} from "./SeoAnchor";
import Link from "./AppLink";
import s from "./KeywordLibrary.module.css";
import {EditorialMarker,channels,planHref} from "./EditorialMarker";
import {loopLabels} from "@/lib/loop-labels";
import {IntakeDetails} from "./ContentWorkIntakePanel";

type Result=LibraryPage & {linksPending?:boolean};
const libraryApi="/api/seo/keyword-library?";
type Raw=Result["rows"][number];
type Group=Result["groups"][number];
type Detail=NonNullable<Result["detail"]>;
type Change=(delta:Record<string,string>,replace?:boolean)=>void;
const keys:Dimension[]=["country","category","topic","intent"];
const titles={terms:"原词",country:"国家",category:"分类",topic:"话题",intent:"意图"};

const pos=(n?:number|null)=>n==null?"—":n.toFixed(2);
const ctr=(m:Measure|null)=>m?.impressions?(m.clicks/m.impressions*100).toFixed(2)+"%":"—";
const date=(d:string)=>d.slice(5).replace("-",".");
const shortDate=(from:string, to:string)=>date(from)+" – "+date(to);
const percent=(a:number,b:number)=>a?(b>a?"+":"")+Math.round((b-a)*100/a)+"%":"—";
const linkOptions={all:"全部外链状态",any:"本页有记录",none:"本页无记录",other:"同词其他页面",...Object.fromEntries(Object.entries(backlinkStages).filter(([key])=>key!=="all"))};
const scopeTitle=(v:string)=>v==="all"?"全部市场":v==="history"?"其他市场与待核":"美国、西班牙、巴西、日本";
const queryKeys=["site","collection","mode","channel","source","day","planWeek","links","scope","stage","q","exact","page","lang","filter","sort","group","entry",...keys];
const reset=Object.fromEntries(queryKeys.filter(k=>!["site","collection","planWeek"].includes(k)).map(k=>[k,""]));
const collections={assigned:loopLabels.words,observed:"按国家查看原词",global:"全球搜索原词",candidates:"研究候选词",overdue:"延期记录",history:"历史原词"};

// Start the initial document's request as soon as the library bundle runs.
// The hook joins the same private, session-scoped read during hydration.
if(typeof window!=="undefined" && location.pathname==="/library"){
  const first=new URLSearchParams(location.search);
  if([...first.keys()].every(k=>k==="planWeek")){
    first.set("mode","active");
    first.set("scope","all");
    first.set("stage","all");
    first.sort();
    if(libraryFirstPage(first))void clientReadCache.read<Result>(libraryApi+first+"&core=1",false,30000,60000).catch(()=>{});
  }
}

function SitePicker({value,change,collection}:{value:LibrarySite|null;change:Change;collection:string|null}){
  return <div className={s.sites} role="group" aria-label="站点">
    {libraryDirectory(collection).map(site=><button key={site} type="button" aria-pressed={site===value}
      onClick={()=>change({...reset,site,collection:collection==="global"&&site==="flatkey.ai"?"observed":collection||""})}>
      {librarySites[site]}<ChevronRight size={14} aria-hidden="true"/>
    </button>)}
  </div>;
}

function Directory({data,p,change,done}:{data:Result;p:URLSearchParams;change:Change;done?:()=>void}) {
  function clear(level:number){
    return Object.fromEntries(keys.slice(level).map(k=>[k,""]));
  }
  function choose(depth:number,value:string,hot=false){
    const field=keys[depth], active=p.get(field)===value;
    const collapse=active&&!hot&&!keys.slice(depth+1).some(k=>p.get(k));
    change({...clear(depth),[field]:collapse?"":value,filter:hot?"heat":"",group:""});
    if(hot||depth===3)done?.();
  }
  function list(i:number):React.ReactNode{
    const group=data.tree[i];
    if(!group)return null;
    return <ul>{group.rows.map(g=>{
      const selected=p.get(group.field)===g.key;
      return <li key={g.key}>
        <FolderRow depth={i} selected={selected} last={i===3} title={g.label} total={g.total} onChoose={()=>choose(i,g.key)}>
          {!!g.hot&&<button className={s.treeHeat} onClick={()=>choose(i,g.key,true)} title={g.hot+" 个热门原词"} aria-label={g.label+"的热门原词 "+g.hot}>
            <HeatMark size={14}/>{g.hot}</button>}
        </FolderRow>
        {selected&&list(i+1)}
      </li>;
    })}</ul>;
  }
  return <div className={s.tree}>
    <div className={s.treeHead}><b>国家和话题</b><button onClick={()=>{change(reset);done?.()}}>重置</button></div>


    {data.site==="flatkey.ai"&&<DirectorySelect className={s.market} label="市场范围" value={p.get("scope")||"all"}
      options={["all","priority","history"].map(value=>({value,label:scopeTitle(value)}))}
      onChange={scope=>change({...clear(0),scope,filter:"",lang:"",q:"",exact:""})}/>}
    <button className={s.rootButton} aria-pressed={!keys.some(k=>p.has(k))} onClick={()=>change({...clear(0),filter:"",group:""})}>
      <span>全部原词</span><small>{fmt(data.tree[0]?.rows.reduce((n,r)=>n+r.total,0))}</small></button>
    <div className={s.dirList}>{list(0)}</div>
    {done&&<button className={s.apply} onClick={done}>查看 {fmt(data.matched)} 条原词</button>}
  </div>;
}
function Badge({r}:{r:Raw}){
  if(r.signals.growth)return <span className={s.green}><TrendingUp size={13}/>点击增长</span>;
  if(r.signals.hot)return <span className={s.orange}><HeatMark size={14}/>展示升温</span>;
  if(r.signals.steady)return <span className={s.gold}><Sparkles size={13}/>持续贡献</span>;
  if(r.signals.opportunity)return <span className={s.violet}>零点击机会</span>;
  return null;
}
function Movement({row}:{row:Raw}){
  const a=row.weeks[2],b=row.weeks[3];
  if(!a||!b)return <>—</>;
  const diff=a.position-b.position;
  return <><span className={Math.abs(diff)<0.005?undefined:diff>0?s.up:s.down}>
    {Math.abs(diff)<0.005?"持平":(diff>0?"↑ ":"↓ ")+pos(Math.abs(diff))}</span><small>{pos(a.position)} → {pos(b.position)}</small></>;
}
const linkUrl=(r:Raw,id="",target="")=>"/backlinks?"+new URLSearchParams({dir0:r.country,term:r.text,
  ...(target?{target}:{}),...(id?{record:id}:{})});
function Progress({r}:{r:Raw}){
  if(!r.links)return <span className={s.muted}>未读取</span>;
  if(!r.links.length&&!r.otherLinks)return <span className={s.muted}>暂无记录</span>;
  const parts=r.links.map(({label,count})=>label+" "+fmt(count));
  const own=r.linkPages.filter(g=>g.bound&&g.total);
  const other=r.linkPages.filter(g=>!g.bound);
  return <div className={s.linkProgress}>
    {parts.length?<Link href={linkUrl(r,"",own.length===1?own[0].url:"")} prefetch={false}
      onClick={e=>e.stopPropagation()} title={parts.join(" · ")} aria-label={r.text+" · "+parts.join(" · ")}>
      {parts.slice(0,3).map((part,i)=><span key={part}>{part}{!i&&<ArrowUpRight size={12}/>}</span>)}
      {parts.length>3&&<span>另有 {parts.length-3} 种状态</span>}
    </Link>:<span className={s.muted}>本页 0 条</span>}
    {!!r.otherLinks&&<Link href={linkUrl(r,"",other.length===1?other[0].url||"unknown":"")} prefetch={false}
      onClick={e=>e.stopPropagation()}>同词其他页 {r.otherLinks} <ArrowUpRight size={12}/></Link>}
  </div>;
}
function Placements({r}:{r:Detail}){
  return <>
    <h3>外链记录</h3>
    {!r.links?<p>外链状态暂时无法读取</p>:!r.placements.length?<p>这个国家的原词暂无关联外链。</p>:
      r.linkPages.map(g=><section className={s.targetBlock} key={g.url}>
        <div><b>{!g.url?"目标页待核":g.bound?g.planned?"计划页":"绑定页":"同词其他页"}</b>
          <span>{g.total} 条记录 · 已上线 {g.live}</span></div>
        {g.url&&(g.planned&&g.bound?<code>{targetLabel(g.url)}</code>:<PageLink item={g}/>)}
        {!!g.total&&<>
          <Link href={linkUrl(r,"",g.url||"unknown")} prefetch={false}>
            {g.statuses.map(({label,count})=>label+" "+count).join(" · ")} <ArrowUpRight size={13}/></Link>
          {r.placements.filter(item=>item.url===g.url).slice(0,5).map(item=><div className={s.placement} key={item.id}>
            <Link prefetch={false} href={linkUrl(r,item.id,g.url||"unknown")}>{item.name} <ArrowUpRight size={13}/></Link>
            <span>{item.status}</span>
            <small>{item.reply==="human"?item.replySummary||"对方已回复":item.reply==="auto"?item.replySummary||"自动回复":"暂无回信记录"} {item.replyDate}</small>
          </div>)}
        </>}
      </section>)}
  </>;
}
function Delivery({r}:{r:Raw}){
  return <><span className={s.status} data-stage={r.stage}>
    {r.stage==="cancelled"?"用户已取消":r.stage==="deferred"&&r.delivery!=="published"?"GPU · 暂缓":
      r.stage==="made"||r.delivery==="published"?"已制作":"待处理"}
  </span>{r.plannedDate&&<small>{r.plannedDate}</small>}</>;
}
function RawTable({rows,open,research,primary}:{rows:Raw[];open:(id:string)=>void;research:boolean;primary:boolean}){
  return <table className={[s.list,s.words].join(" ")}>
    <thead><tr>{["关键词",research?"数据来源":"制作状态","展示","点击","平均位置","位置周变化",primary?"外链进度":loopLabels.intent,"页面关联"].map(v=><th scope="col" key={v}>{v}</th>)}</tr></thead>
    <tbody>{rows.map(r=>{
      const active=r.signals.growth||r.signals.hot||r.signals.steady;
      return <tr key={r.id} onClick={()=>open(r.id)} data-active={active}>
        <td><button dir="auto" onClick={e=>{e.stopPropagation();open(r.id)}}>{r.text}</button>
          <small className={s.termNote} title={r.topic}>{r.language||(r.conflict?"语种冲突":"语种待核")} · {r.name} · {r.topic}</small><EditorialMarker item={r.marker}/><Badge r={r}/>{r.priority&&<small className={s.orange}>选题优先级</small>}</td>
        <td>{research?<span className={s.status}>{r.researchCount?loopLabels.keywords:r.stats || r.shown?"GSC":r.recorded?loopLabels.words:"历史记录"}</span>:<Delivery r={r}/>}</td>
        <td data-name="展示">{fmt((r.stats??r.pageSample)?.impressions)}{r.pageSample&&<small>单页 · {r.pageSample.days} 天</small>}</td><td data-name="点击">{fmt((r.stats??r.pageSample)?.clicks)}</td>
        <td data-name="平均位置">{pos((r.stats??r.pageSample)?.position)}</td>
        <td data-name="位置周变化"><Movement row={r}/></td>
        <td data-name={primary?"外链进度":loopLabels.intent}>{primary?<Progress r={r}/>:r.intent}</td>
        <td><span>{r.shown?"命中 "+r.shown+" 页":"未见落点"}</span><small className={r.mismatch?s.down:undefined}>{r.mismatch?"核对目标页":r.bound?"关联 "+r.bound+" 页":"未绑定"} <ChevronRight size={12}/></small></td>
      </tr>;
    })}</tbody>
  </table>;
}

function GroupTable({rows,view,open}:{rows:Group[];view:Result["view"];open:(g:Group)=>void}){
  return <table className={[s.list,s.groups].join(" ")}>
    <thead><tr>{[titles[view],"原词 / 热门","展示","点击","CTR","平均位置","可比原词","展示周变化"].map(v=><th scope="col" key={v}>{v}</th>)}</tr></thead>
    <tbody>{rows.map(g=><tr key={g.key} onClick={()=>open(g)} data-active={g.signals.hot||g.signals.growth}>
      <td><button onClick={e=>{e.stopPropagation();open(g)}}>{g.label}</button><small>语种待核 {fmt(g.unknown)} · 有数据 {fmt(g.measured)}</small></td>
      <td><span>{fmt(g.total)} 条</span>{g.hot>0&&<span className={s.orange}><HeatMark size={14}/>{fmt(g.hot)} 词</span>}</td>
      <td data-name="展示">{fmt(g.stats?.impressions)}</td><td data-name="点击">{fmt(g.stats?.clicks)}</td>
      <td data-name="CTR">{ctr(g.stats)}</td><td data-name="平均位置">{pos(g.stats?.position)}</td>
      <td data-name="可比原词">{fmt(g.compared)} / {fmt(g.total)}<small>{Math.round(100*g.compared/g.total)}%</small></td>
      <td>{g.comparable&&g.before&&g.after?<><span>{percent(g.before.impressions,g.after.impressions)}</span>
        <small>{fmt(g.before.impressions)} → {fmt(g.after.impressions)}</small></>:<span>样本不足</span>}
        {g.signals.hot&&<span className={s.orange}><HeatMark size={12}/>展示升温</span>}
        {g.signals.growth&&<span className={s.green}>点击增长</span>}</td>
    </tr>)}</tbody>
  </table>;
}
function Metrics({stats}:{stats:Measure|null}){
  return <>{stats?<small>展示 {fmt(stats.impressions)} · 点击 {fmt(stats.clicks)} · CTR {ctr(stats)} · 平均位置 {pos(stats.position)}</small>:<small>没有可见统计行</small>}</>;
}
function PageLink({item}:{item:{url:string;hidden?:boolean;planned?:boolean}}){
  if(item.planned)return <><small>计划页 · 尚未验收</small><div><code>{item.url}</code></div></>;
  return <><SeoAnchor target="_blank" rel="noreferrer" href={item.url}>{item.url} <ArrowUpRight size={13}/></SeoAnchor>{item.hidden&&<small>参数或段落内容已隐藏</small>}</>;
}
function KeywordPerformance({r,data}:{r:Detail;data:Result}){
  const {stats,weeks}=r;
  const a=weeks[2], b=weeks[3];
  const comparable=a?.days===7 && b?.days===7;
  const delta=(n:number,unit="",digits=0,betterLower=false)=>{
    const value=Number(n.toFixed(digits));
    const gain=betterLower?value<0:value>0;
    return <span className={!value?undefined:gain?s.up:s.down}>
      {value===0?"持平":(betterLower?(gain?"提升 ":"下降 "):(value>0?"+":"−"))+Math.abs(value).toFixed(digits)+unit}
    </span>;
  };
  return <section className={s.performance}>
    <h3>{data.site==="flatkey.ai"?"GSC 站点表现":"GSC · "+loopLabels.destination}</h3>
    {data.start&&data.end&&<small>{data.start} 至 {data.end} · 洛杉矶时间</small>}
    <dl className={s.termStats}>{[["展示",fmt(stats?.impressions)],["点击",fmt(stats?.clicks)],
      ["CTR",ctr(stats)],["平均位置",pos(stats?.position)]].map(([label,value])=>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {data.start&&<table className={s.weeks}><thead><tr>{["周区间","展示","点击","CTR","平均位置"].map(k=><th scope="col" key={k}>{k}</th>)}</tr></thead>
      <tbody>{weeks.map((w,i)=><tr key={i}><td>{shortDate(shift(data.start!,7*i),shift(data.start!,7*i+6))}</td>
        <td>{fmt(w?.impressions)}</td><td>{fmt(w?.clicks)}</td><td>{ctr(w)}</td><td>{pos(w?.position)}</td></tr>)}</tbody>
      {comparable&&<tfoot><tr><th scope="row">最近一周环比</th>
        <td>{delta(b.impressions-a.impressions)}</td><td>{delta(b.clicks-a.clicks)}</td>
        <td>{a.impressions&&b.impressions?delta(100*(b.clicks/b.impressions-a.clicks/a.impressions)," 个百分点",2):"—"}</td>
        <td>{delta(b.position-a.position,"",2,true)}</td></tr></tfoot>}
    </table>}
    <p>{stats?"28 天中有 "+stats.days+" 天返回该原词。":"暂无完整的 28 天汇总。"}
      {stats?.days!==28&&"缺行显示为 —，不能视为零。"}{!comparable&&"最近两周数据不全，暂不比较。"}</p>
    {!stats&&r.pageSample&&<div className={s.info}>单页样本 · {r.pageSample.days} 天<Metrics stats={r.pageSample}/></div>}
  </section>;
}

function More({r,data,week,change}:{r:Detail;data:Result;week:string;change:Change}){
  const primary=data.site==="flatkey.ai";
  const archive=primary && !["US","ES","BR","JP"].includes(r.country);
  const linked=new Set(r.bindings.map(b=>b.taskId));
  return <div className={s.more+" "+s.termDetail}>
    <h2 dir="auto">{r.text}</h2>
    <div className={s.byline}>{librarySites[data.site]} · {r.name} · {r.country} · {r.language||"语种待核"} <Badge r={r}/></div>
    {!!r.evidence.length&&(data.collection==="assigned"||data.collection==="overdue")&&<div className={s.byline}><Delivery r={r}/></div>}
    <div className={s.termActions}>
      <button className={s.textLink} onClick={()=>change({...reset,mode:"research",scope:"all",q:r.text,exact:"1"})}>跨市场搜索同一原词 <ChevronRight size={13}/></button>
      <Link href={"/competitors?"+competitorQuery({site:data.site,country:r.country,q:r.text,
        planWeek:r.planRecord?.week||week,record:r.planRecord?.id})}>{loopLabels.competitors} ↗</Link>
      {r.planRecord&&<Link prefetch={false} href={planHref(r.planRecord.week,{stage:"all",record:r.planRecord.id})}>{loopLabels.plan} ↗</Link>}
    </div>
    <IntakeDetails evidence={r.evidence} week={week}/>
    <KeywordPerformance r={r} data={data}/>
    <h3>独立自然排名</h3>
    {!r.ranks.length&&<p>尚无同词同市场的可核排名记录。</p>}
    {r.ranks.map((v,i)=><div key={i}><b>第 {fmt(v.rank)} 位</b> · {observationDay(v.checkedAt)} {v.url&&<PageLink item={v}/>}</div>)}
    <p>这里保留独立采集时的名次，GSC 平均位置单列。</p>
    <h3>Google 实际命中 · {r.pages.length} 页</h3>
    {r.mismatch&&<p className={s.warning}>命中页与目标页没有重合，先核对搜索意图。</p>}
    {!r.pages.length&&<p>本期未返回该原词的页面记录。</p>}
    {r.pages.map((u,i)=><section key={i} className={s.binding}>
      {u.target&&<small>已关联</small>}<PageLink item={u}/>
      {u.stats?<Metrics stats={u.stats}/>:<small>只返回了段落链接</small>}
      {!!u.fragments.length&&<details><summary>{u.fragments.length} 条段落链接 · 归为一页</summary>
        {u.fragments.map((f,j)=><div key={j}><PageLink item={f}/><Metrics stats={f.stats}/></div>)}</details>}
    </section>)}
    <p>页面数据只用于核对落点，不能与站点数据相加。锚点保留在明细里。</p>
    <h3>计划与交付</h3>
    {[...new Set(r.evidence.map(item=>item.basis==="history"&&item.originalWeek?
      item.deferred?"GPU · 暂缓":loopLabels.expired:
      ({intake:"已登记",assignment:"已纳入周计划",plan:"已纳入周计划",inventory:"已核实线上页面",publication:"已验收发布",history:"历史发布记录",review:"审核通过"})[item.basis]))].map(label=><p key={label}>{label}</p>)}
    {!r.boundPages.length&&<p>尚未绑定目标页。</p>}
    {r.boundPages.map((u,i)=><div key={i}>{!u.planned&&<small>目标页 </small>}<PageLink item={u}/></div>)}
    {!!r.related.length&&<details className={s.binding}><summary>词库中另有 {r.related.length} 个相关网址</summary>
      {r.related.map((u,i)=><div key={i}><PageLink item={u}/></div>)}</details>}
    {r.bindings.map((b,i)=><section key={i} className={s.binding}>
      <b>{b.previous?"历史版本 · ":""}{b.state}</b> · {b.language||"页面语种待核"} {b.date&&(b.planned&&b.taskLink?" · 原定 ":" · ")+observationDay(b.date)}
      {b.need&&<p dir="auto">{b.need}</p>}
      {b.research&&<p>{loopLabels.volume} {fmt(b.research.volume)} · KD {fmt(b.research.difficulty)} · {observationDay(b.research.observedAt)}</p>}
      {b.review&&<p>Top 10 · {b.review.topTen}/10 · 实际打开前5页 {b.review.openedFirstFive}/5 · 重复任务 {b.review.duplicateCount} · {observationDay(b.review.reviewedAt)}</p>}
      {b.taskId&&(!b.taskLink?<p>{b.taskId}</p>:
        <Link className={s.originalLink} prefetch={false} href={"/work/"+encodeURIComponent(b.taskId)+(week?"?planWeek="+encodeURIComponent(week):"")}><span>{b.taskId}</span><ArrowUpRight size={13} aria-hidden="true"/></Link>)}
      {b.url&&!r.boundPages.some(u=>u.url===b.url&&u.planned)&&<div>{b.cancelled?<code>{b.url}</code>:<PageLink item={b}/>}</div>}
      {b.version&&<small>版本 {b.version}</small>}
    </section>)}
    {r.taskIds.filter(id=>!linked.has(id)).map(id=><p key={id}>{id}</p>)}
    <EditorialMarker item={r.marker} detail/>
    {primary&&<Placements r={r}/>}
    <h3>关键词信息</h3>
    <div className={s.info}>{r.category} › {r.topic} › {r.intent}</div>
    <p>{r.savedCategory?"原单分类":"分类建议"} · {r.savedTopic?"已有 TopicMap 话题":"话题待核"} · 意图建议</p>
    {r.topics.length>1&&<p>关联话题 {r.topics.map(t=>t.name).join("、")}</p>}
    {r.languages.length>0&&<p>原词语种 {r.languages.join("、")} · 依据为{r.languagesFrom.join("、")}。</p>}
    {r.conflict&&<p className={s.warning}>语种记录有冲突，核实原词后再排期。</p>}
    {!!r.configured.length&&<p>目标页语言记录 {r.configured.join("、")}</p>}
    {archive&&<p className={s.warning}>该市场不安排新博客。功能页仍可按计划制作。</p>}
    {r.priority&&<section className={s.binding}><b>选题优先级 · GSC</b>
      <p><button className={s.textLink} dir="auto" onClick={()=>change({...reset,collection:"",mode:"research",
        scope:"all",country:r.country,q:r.priority!.text,exact:"1",entry:r.priority!.id})}>{r.priority.text} ↗</button></p>
      <p>展示 {fmt(r.priority.before.impressions)} → {fmt(r.priority.after.impressions)} · 点击 {fmt(r.priority.before.clicks)} → {fmt(r.priority.after.clicks)}</p>
    </section>}
    {!!r.research.length&&<h3>{loopLabels.keywords} · {loopLabels.competitors}</h3>}
    {r.research.map((item,i)=><section className={s.binding} key={[item.id,i].join(":")}>
      {item.id&&<b>{item.taskLink?<ResearchTaskLink id={item.id} planWeek={week}/>:item.id}</b>}
      <p>{r.country} · {item.queryLanguage && item.queryLanguage!=="unknown"?item.queryLanguage:"语种待核"} · {loopLabels.sourceDate} {observationDay(item.id?item.metricDate:item.reviewedAt,"—")}</p>
      <p>{loopLabels.volume} {fmt(item.volume)} · KD {fmt(item.difficulty)}</p>
      <p>自然结果 {fmt(item.organic)} / 10 · 前五分析 {fmt(item.analysis)} / 5 · {observationDay(item.reviewedAt,"—")}</p>
      {item.page&&<div>{loopLabels.destination} <PageLink item={item.page}/></div>}
      {item.related.map((page,j)=><div key={j}>相关页 · <PageLink item={page}/></div>)}
    </section>)}
  </div>;
}
// Archived, capped native tables. The receipt is bound to the last fully
// verified day. These observations are separate from keyword and market metrics.
const discovery = {
  through:"2026-12-21", start:"2026-12-22", end:"2026-12-29",
  siteClicks:1077, queryClicks:302, queryRows:8000, pageRows:8000,
};

function Rules({data}:{data:Result}){
  return <div className={s.more}>
    <h2>制作状态</h2>
    <p>已制作包含各周已上线的内容和独立审核通过的稿件。每个国家的同一原词只计一次。</p>
    <p>{loopLabels.historyNote}</p>
    {data.site==="flatkey.ai"&&<><h3>外链进度</h3>
    <p>按国家、原词和目标网址精确关联。同词其他页的记录单列，投稿或收到回复后仍需验收才计入已上线。数字代表外链条数，筛选框里的数字代表关键词数。一个词可以同时有多种外链状态。自动回复与对方直接回复分开统计。</p></>}
    <h3>怎样判断热门</h3>
    <p>火焰旁的数字是组内符合任一热门条件的原词数。同一词在同一市场只计一次。</p>
    <h3>展示升温</h3><p>上周至少 20 次展示，本周至少 50 次。净增至少 30 次，且增幅至少 50%。</p>
    <h3>点击增长</h3><p>上周至少 5 次点击，本周多出至少 5 次且增长至少 30%。平均位置下滑不超过 1 位。</p>
    <h3>持续贡献</h3><p>近 28 天至少 20 次点击，每周都至少 2 次。</p>
    <h3>零点击机会</h3><p>28 天内至少 10 次展示，平均位置在第 5 到 30 位，点击为 0。先核对实际页面和用户需要，不凭这一个信号删除页面。</p>
    <h3>国家、分类、话题和意图</h3><p>分组的周变化只比较两周都有可见记录的原词。可比原词占比达到 80% 才标记组别增长。词库按国家和原词精确匹配。业务分类、话题优先读原记录，缺项显示分类建议。目标页优先取同词同国的任务和交付记录，缺失时参考词库关联网址。意图按原词初筛，需结合搜索结果核对。</p>
    <h3>数据范围</h3>{data.site==="flatkey.ai"?<p>GSC 网页搜索按洛杉矶定稿日统计，每日巡检补齐缺日。站点数据按展示加权计算平均位置。页面记录只用于核对落点。</p>:<p>{librarySites[data.site]} · GSC · {loopLabels.country} / {loopLabels.destination} / {loopLabels.query}</p>}
    {data.site==="flatkey.ai" && data.end===discovery.through && <section className={s.binding}>
      <h3>GSC 发现期</h3>
      <p>{discovery.start} 至 {discovery.end} · 洛杉矶时间</p>
      <p>站点点击 {fmt(discovery.siteClicks)} · 可见查询点击 {fmt(discovery.queryClicks)}</p>
      <p>查询 {fmt(discovery.queryRows)} 行 · 页面 {fmt(discovery.pageRows)} 行</p>
      <p>GSC 原始报告中,每张表每天最多显示 1,000 行。数据是否为最终值尚未确认,国家与查询、页面与查询的关联也尚未确认。因此这部分数量单独呈现,不计入正式关键词总量。</p>
    </section>}
    <p>报告只含 Google 返回的可见行，隐私过滤和缺行会影响覆盖。目标国家和页面语言不能证明原词语种。不同语言的历史记录会保留。</p>
    <p>这些信号只供选题和复盘，不触发发布或付费查询。</p>
    <div className={s.binding}>可见原词与市场组合 {fmt(data.universe)}
      <small>目标词库读取时间 {observationStamp(data.catalogAt,"待核")}（洛杉矶时间）</small>
      <small>最近一次明细读取 {data.observed||"待核"}</small>
      {!!data.missing.length&&<small>缺失日期 {data.missing.join("、")}</small>}
    </div>
  </div>;
}
function Body({initial,week}:{initial:string;week:string}){
  const search=useSearchParams()?.toString()??initial;
  const params=queryString(new URLSearchParams(search));
  const [draft,setDraft]=useState<{search:string;text:string}|null>(null);
  const p=new URLSearchParams(params);
  const list=new URLSearchParams(p);
  list.delete("entry");
  if (p.get("mode") === "research") list.set("details","page");
  list.sort();
  const key=libraryApi+list;
  const core=libraryFirstPage(list);
  const initialPage=useSeoRead<Result>(core?key+"&core=1":key,{keepPreviousData:true,showFeedback:false,ttlMs:30000,waitForInitialRead:true});
  const complete=useSeoRead<Result>(core && initialPage.data?.linksPending ? key : null,{showFeedback:false,ttlMs:30000});
  // Replace the entire result once the verified ledger arrives, so stale
  // statuses cannot be attached to a new page, filter, site or revision.
  const currentData=complete.data??initialPage.data;
  const {previousData,error,pending}=initialPage;
  const retry=initialPage.data?.linksPending?complete.retry:initialPage.retry;
  // Start only after the assigned rows have rendered. The archive may update
  // the warning, but never replaces the visible rows or resets a filter.
  const rankingStatus=useSeoRead<{complete:boolean}>(currentData?.historyDeferred && !currentData.linksPending ? "/api/seo/keyword-library?historyCheck=1" : null,
    {showFeedback:false,ttlMs:30000});
  const [dialog,setDialog]=useState<"directory"|"rules"|null>(null);
  const change=useCallback<Change>((delta,replace=false)=>{
    const url=new URL(location.href);
    const next=new URLSearchParams(url.search);
    if(next.get("filter")==="review"){
      next.delete("filter");
      next.set("stage","pending");
    }
    const current=next.get("stage")||"all";
    if(!("page" in delta)&&(!("entry" in delta)||"q" in delta))next.delete("page");
    if(!("entry" in delta))next.delete("entry");
    for(const [name,value] of Object.entries(delta)){
      if(!value||value==="all"&&name==="filter"||value==="1"&&name==="page")next.delete(name);
      else next.set(name,value);
    }

    if(!("stage" in delta))next.set("stage",current);
    setDraft(null);
    url.search=next.toString();
    if(location.href!==url.href) {
      const fromList = !replace && delta.entry && !new URLSearchParams(location.search).has("entry");
      history[replace?"replaceState":"pushState"](fromList?{keywordDetail:delta.entry}:null,"",url);
    }
  },[]);
  useEffect(()=>{
    const back=()=>{setDialog(null);setDraft(null);};
    addEventListener("popstate",back);return ()=>removeEventListener("popstate",back);
  },[]);
  const q=p.get("q")||"";
  const text=draft?.search===search?draft.text:q;
  useEffect(()=>{
    if(text===q)return;
    const timer=setTimeout(()=>{
      if(location.pathname==="/library"&&new URLSearchParams(location.search).toString()===search)
        change({q:text,exact:""},true);
    },260);
    return ()=>clearTimeout(timer);
  },[text,q,search,change]);
  const site=librarySite(p.get("site"));
  const primary=site==="flatkey.ai";
  // Clear stale rows synchronously when switching sites, including on back/forward.
  const controls=currentData??previousData;
  const data=controls?.site===site?controls:undefined;
  const research=p.get("mode")==="research";
  const assigned=!research && !p.has("collection");
  const waiting=pending&&!currentData;
  const entry=p.get("entry");
  const inline=entry && /^[a-f0-9]{32}$/.test(entry) ? currentData?.details?.[entry] : undefined;
  const lookup=useSeoRead<Result>(entry && currentData && !inline ? "/api/seo/keyword-library?"+params : null,
    {showFeedback:false,ttlMs:30000});
  const selected=inline ?? (lookup.data?.site===site && lookup.data?.detail?.id===entry ? lookup.data.detail : null);
  const filter=p.get("filter")||"all";
  const candidates=p.get("collection")==="candidates";
  const pendingTerms=assigned && data?.stage==="pending" && data.view==="terms";
  const labels={working:loopLabels.inProgress,blocked:loopLabels.waiting,heat:"热门原词",hot:"展示升温",growth:"点击增长",steady:"持续贡献",opportunity:"零点击机会",multi:"命中多页",mismatch:"核对目标页",
    missing:"未见统计行",pending:"语种待核",open:"意图待核",linked:"已绑定页面"};
  const [extra,setExtra]=useState(false);
  const warnings = data?.warnings.filter(warning => warning !== "近期 GSC 数据待更新") ?? [];
  if(currentData?.historyDeferred && (rankingStatus.error || rankingStatus.data?.complete===false))
    warnings.push("历史排名记录未读齐");
  const advanced=!!(p.has("channel")||p.has("source")||p.has("day")||p.has("lang")||p.has("sort")||p.has("group")||p.has("exact")||filter!=="all"&&filter!=="heat");
  const close=()=>setDialog(null);
  const open=(entry:string)=>change({entry});
  const path=keys.filter(k=>p.has(k));
  const drill=(g:Group)=>change({[data!.view]:g.key,group:""});
  const toggle=(v:string)=>change({filter:filter===v?"":v,group:""});
  function rowLabel(field:Dimension){
    const val=p.get(field);
    return data?.tree.find(t=>t.field===field)?.rows.find(v=>v.key===val)?.label||val;
  }
  return <main className={s.shell}>
    <PageHeader active="opportunities" planWeek={p.get("planWeek")||week}/>
    <div className={s.canvas}>
      <header className={s.heading}>
        <div><h1>{research?"搜索原词":"总词库"} {data?.local&&<small>本地快照</small>}</h1>
          <div className={s.sub}>{site&&<b>{librarySites[site]}</b>}
            {currentData?.end&&currentData.start&&<span> · GSC · {!primary&&loopLabels.destination+" · "}{currentData.start} 至 {currentData.end}</span>}</div>
        </div>
        <div className={s.headingTools}>
          {!research&&<DirectorySelect label="词库目录" value={p.get("collection")||"assigned"}
            options={Object.entries(collections).filter(([v])=>!(primary&&v==="global")&&site&&libraryDirectory(v).includes(site)).map(([value,label])=>({value,label}))}
            onChange={value=>change({...reset,collection:value==="assigned"?"":value})}/>}
          {research?<Link prefetch={false} href={"/library?"+new URLSearchParams({site:site||"flatkey.ai",...(week?{planWeek:week}:{})})}>返回总词库</Link>:data&&(assigned||data.collection==="overdue")&&<DirectorySelect className={s.weekPicker} label="选择计划周" icon={<CalendarDays size={16}/>}
            value={data.planWeek} onChange={planWeek=>change({planWeek,stage:assigned?"pending":""})}
            options={data.weeks.map(({start,end,pending})=>({value:start,label:(start===data.currentWeek?"当前周 · "+shortDate(start,end):start.slice(0,4)+"."+shortDate(start,end))+(assigned?" · 待处理 "+pending:"")}))}/>}
          <div className={s.actions}>
          <button onClick={()=>setDialog("rules")} disabled={!currentData}><CircleHelp size={15}/>数据口径</button></div></div>
      </header>
      {!research&&<SitePicker value={site} collection={p.get("collection")} change={change}/>}
      {error?<div className={s.warning} role="alert">词库读取失败，请检查登录状态。<button onClick={retry}>重试</button></div>:
        !data?<div className={s.loader} role="status" aria-busy={pending}>正在读取原词和最近四周的表现…</div>:<>
          {currentData&&(warnings.length>0||data.missing.length>0)&&<p className={s.warning} role="status">
            {warnings.join(" · ")}{data.missing.length>0?" 近 28 天缺 "+data.missing.length+" 天，暂不汇总全期。":""}</p>}
          {currentData&&primary&&!data.linksAvailable&&(!currentData.linksPending||complete.error)&&<p className={s.warning}>外链状态暂时无法读取。<button className={s.textLink} onClick={retry}>重试</button></p>}
          <div className={research?undefined:s.layout}>
            {!research&&<aside className={s.side} aria-label="词库目录" inert={waiting}><Directory data={data} p={p} change={change}/></aside>}
            <section className={s.panel} aria-busy={waiting}>
              {!research&&<>
              {assigned&&<StageTabs label="制作状态" choices={{all:"全部",pending:"待处理",made:"已制作"}}
                counts={data.stageCounts} active={data.stage==="pending"||data.stage==="made"?data.stage:"all"}
                change={stage=>change({stage})}/>}
              <div className={s.toolsRow}>
                <div className={s.crumbs}>
                  <button className={s.mobile} disabled={waiting} onClick={()=>setDialog("directory")}><Filter size={15}/>目录</button>
                  {waiting?<span role="status">正在读取…</span>:!path.length?<b>{primary?scopeTitle(p.get("scope")||"all"):librarySites[data.site]}</b>:path.map(k=>
                    <button key={k} onClick={()=>change(Object.fromEntries(keys.slice(keys.indexOf(k)).map(x=>[x,""])))}>{rowLabel(k)}<X size={12}/></button>)}
                </div>
                <div className={s.filters}>
                  <label><Search size={16}/><input aria-label="搜索词库" value={text} onChange={e=>setDraft({search,text:e.target.value})} type="search" maxLength={500} placeholder="搜索原词、话题或网址"/></label>
                  {primary&&<DirectorySelect label="外链状态" value={data.linkFilter} className={s.linkSelect}
                    options={Object.entries(linkOptions)
                      .filter(([k])=>["all","any","none",data.linkFilter].includes(k)||data.linkCounts[k])
                      .map(([value,label])=>({value,label:label+(value==="all"?"":" "+fmt(data.linkCounts[value]))}))}
                    disabled={!data.linksAvailable} onChange={value=>change({links:value==="all"?"":value})}/>}
                  {candidates&&<button className={s.control} aria-pressed={filter==="priority"} onClick={()=>toggle("priority")}>选题优先级 {fmt(data.counts.priority)}</button>}
                  <button className={s.control} aria-pressed={filter==="heat"} onClick={()=>toggle("heat")}><HeatMark size={16}/>热门 {fmt(data.counts.heat)}</button>
                  <button className={s.control} aria-expanded={extra} data-on={advanced} onClick={()=>setExtra(!extra)}><SlidersHorizontal size={15}/>筛选{advanced?" · 已选":""}</button>
                </div>
              </div>
              {extra&&<div className={s.extras}><div className={s.filters}>
                {assigned&&primary&&<DirectorySelect label="工作类型" value={p.get("channel")||""} onChange={channel=>change({channel})}
                  options={[{value:"",label:"全部类型"},...channels.map(value=>({value,label:loopLabels[value]}))]}/>}
                {assigned&&<DirectorySelect label="来源" value={p.get("source")||""} onChange={source=>change({source})}
                  options={[{value:"",label:"来源 · 全部"},...data.sourceTags.map(value=>({value,label:value}))]}/>}
                {assigned&&<label>日期<input type="date" aria-label="执行日期（北京时间）" value={p.get("day")||""} onChange={e=>change({day:e.target.value})}/></label>}
                <DirectorySelect value={filter} label="关键词表现" onChange={value=>change({filter:value})}
                  options={[{value:"all",label:"全部表现"},...Object.entries({...labels,...(candidates?{priority:"选题优先级"}:{})}).map(([value,text])=>({value,label:text+" "+fmt(data.counts[value as keyof typeof labels])}))]}/>
                <DirectorySelect value={p.get("lang")||""} label="原词语种" onChange={lang=>change({lang})}
                  options={[{value:"",label:"全部语种"},...data.languages.map(([value,count])=>({value,label:(value==="?"?"语种待核":value)+" "+fmt(count)})),
                    ...(p.get("lang")&&!data.languages.some(([v])=>v===p.get("lang"))?[{value:p.get("lang")!,label:p.get("lang")+" 0"}]:[])]}/>
                <DirectorySelect value={p.get("sort")||(pendingTerms?"":"impressions")} label="排序" onChange={sort=>change({sort})}
                  options={Object.entries({...(pendingTerms?{"":"执行日期（北京时间）"}:{}),impressions:"按展示量",clicks:"按点击量",position:"按平均位置",growth:"按展示增量",heat:"热门优先",ctr:"按 CTR",...(candidates?{priority:"选题优先级"}:{})}).map(([value,label])=>({value,label}))}/>
                <DirectorySelect label="按维度查看" value={data.view} onChange={value=>change({group:value==="terms"?"":value})}
                  options={(["terms",...keys] as const).map(value=>({value,label:"按"+titles[value]+"查看"}))}/>
              </div>
              <div className={s.quick}>
                {q&&<button aria-pressed={p.get("exact")==="1"} onClick={()=>change({exact:p.get("exact")==="1"?"":"1"})}>原词精确匹配</button>}
                <button className={s.textLink} onClick={()=>change(reset)}>清空筛选</button>
              </div></div>}
              </>}

              {waiting?<div className={s.loader} role="status">正在读取原词和最近四周的表现…</div>:<>
              {data.total===0?<div className={s.loader}>没有符合条件的原词。<button className={s.textLink} onClick={()=>change(reset)}>重置筛选</button></div>:
                data.view==="terms"?<RawTable rows={data.rows} open={open} primary={primary} research={!assigned&&data.collection!=="overdue"}/>:<GroupTable rows={data.groups} view={data.view} open={drill}/>}
              <div className={s.footer}>
                <span role="status">{fmt(data.total)} {data.view==="terms"?"条原词":"组"}</span>
                {data.maxPage>1&&<div className={s.pager}>
                  <button disabled={data.page===1} aria-label="上一页" onClick={()=>change({page:String(data.page-1)})}><ChevronLeft size={16}/></button>
                  {data.page} / {data.maxPage}
                  <button disabled={data.page===data.maxPage} aria-label="下一页" onClick={()=>change({page:String(data.page+1)})}><ChevronRight size={16}/></button>
                </div>}
              </div>
              </>}
            </section>
          </div>
          {dialog&&currentData&&<Modal label={dialog==="directory"?"词库目录":"数据口径"} close={close}>
            {dialog==="directory"?<Directory data={data} p={p} change={change} done={close}/>:<Rules data={data}/>}
          </Modal>}
          {entry&&<Modal key={entry} label="原词详情" wide close={()=>{
            if(history.state?.keywordDetail===entry)history.back();
            else change({entry:""},true);
          }}>
            {selected?<More r={selected} data={inline?data:lookup.data!} week={selected.plannedWeek||data.planWeek} change={change}/>:
              lookup.error?<p className={s.warning} role="alert">{lookup.error} <button onClick={lookup.retry}>重试</button></p>:
              waiting||lookup.pending?<div role="status" className={s.more}>
                <h2 dir="auto">{currentData?.rows.find(r=>r.id===entry)?.text}</h2><p>正在读取…</p></div>:
              <p className={s.loader}>当前筛选范围内没有这条原词。</p>}
          </Modal>}
        </>}
    </div>
  </main>;
}
function queryString(value:URLSearchParams){
  const out=new URLSearchParams();
  const research=value.get("mode")==="research"&&value.get("exact")==="1"&&!!value.get("q");
  for(const k of research?["site","q","exact","country","entry","page","planWeek"]:queryKeys)if(value.get(k))out.set(k,value.get(k)!);
  // An exact competitor lookup can open its topic, then drill into that
  // same topic. Keep unrelated directory and assignment filters out.
  if(research){
    if(value.get("group")==="topic")out.set("group","topic");
    else if(!value.has("group")&&value.get("topic"))out.set("topic",value.get("topic")!);
  }
  out.set("mode",research?"research":"active");
  if(out.get("collection")==="global"&&librarySite(out.get("site"))==="flatkey.ai")out.set("collection","observed");
  if(!["candidates","overdue","history","observed","global"].includes(out.get("collection")||""))out.delete("collection");
  const site=librarySite(out.get("site"));
  if(site)restrictLibraryScope(out,site);
  if(out.has("collection")){out.delete("stage");out.delete("channel");out.delete("source");out.delete("day");}
  if(librarySite(out.get("site"))!=="flatkey.ai"){
    out.delete("links");out.delete("channel");out.set("scope","all");
  }
  if(!out.has("scope"))out.set("scope","all");
  if(["research","review"].includes(out.get("stage")||""))out.set("stage","pending");
  if(!["pending","made"].includes(out.get("stage")||""))out.set("stage","all");
  if(out.get("filter")==="review"){out.delete("filter");out.set("stage","pending");}
  if(["recorded","discovered"].includes(out.get("filter")||""))out.delete("filter");
  return out.toString();
}
export function KeywordLibrary({initial,planWeek}:{initial:string;planWeek?:string}){
  return <Body initial={initial} week={planWeek||""}/>;
}
