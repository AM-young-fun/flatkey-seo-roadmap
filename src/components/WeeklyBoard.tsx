"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {Library,Archive,ChevronLeft,ChevronRight,X,ArrowRight,Search} from "lucide-react";
import Link from "./AppLink";
import {HeatMark} from "./HeatMark";
import { SeoAnchor } from "./SeoAnchor";
import {PageHeader} from "./PageHeader";
import {views,period,shift,menuWeeks,type View,type Row,type summary} from "@/lib/weekly-board";
import type {TrafficOverview} from "@/lib/seo-traffic-overview";
import s from "./WeeklyBoard.module.css";

type Totals=ReturnType<typeof summary>;
type Data={
  window:ReturnType<typeof period>;menu:string[];localPreview:boolean;
  keywords:Totals|null;links:Totals|null;published:{blogs:number;landings:number;refresh:number;languages:number}|null;
  unplanned:number|null;archived:number|null;counts:Totals|null;due:Row[];blocked:number|null;held:number|null;rows:Row[];total:number;index:number;size:number;
};
const paths={overview:"/",keywords:"/opportunities",backlinks:"/backlinks"};
const md=(date:string)=>date.slice(5,10).replace("-", ".");
const display=(date:string)=>date==="past"?"过往周":md(date)+" – "+md(shift(date,6));
const full=(date:string)=>date==="past"?"2026 年 12 月 18 日以前":date.slice(0,4)+" 年 "+display(date)+" · 周五至周四";
const format=(n:number|null|undefined)=>n==null?"—":n.toLocaleString("zh-CN");
function useReport<T>(url:string){
 const [result,setResult]=useState<{url:string;value?:T;error?:string}>();
 const [version,bump]=useState(0);
 useEffect(()=>{
  if(!url)return;
  const abort=new AbortController();
  fetch(url,{signal:abort.signal,cache:"no-store",credentials:"same-origin"}).then(async response=>{
   if(!response.ok)throw Error("unavailable");
   const value=await response.json() as T;
   if(!abort.signal.aborted)setResult({url,value});
  }).catch(()=>{if(!abort.signal.aborted)setResult({url,error:"读取失败，请稍后重试。"});});
  return ()=>abort.abort();
 },[url,version]);
 const retry=useCallback(()=>{setResult(undefined);bump(v=>v+1);},[]);
 return {data:result?.url===url?result.value:undefined,error:result?.url===url?result.error:undefined,retry};
}
function Stats({value}:{value:Totals}){
 const lines=[["计划合计",value.total],["新增",value.added],["顺延",value.carry],["已完成",value.done],["剩余",value.open]];
 return <dl className={s.stats}>{lines.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
function Detail({row,dismiss,week}:{row:Row;dismiss:()=>void;week:string}){
 const panel=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const node=panel.current;if(!node)return;node.showModal();return ()=>node.close();},[]);
 return <dialog ref={panel} aria-label="计划详情" className={s.drawer} onCancel={dismiss} onClick={e=>{if(e.target===panel.current)dismiss()}}>
  <section><div className={s.flex}><span>{row.action}</span><button type="button" onClick={dismiss} aria-label="关闭详情"><X size={20}/></button></div>
   <h2>{row.name}</h2><span className={s.badge} data-level={row.level}>{row.status}</span>
   {row.carried&&<p>自 {row.original} 顺延，沿用原任务。</p>}
   {row.url&&<p><SeoAnchor href={row.url} target="_blank" rel="noreferrer">{row.url}</SeoAnchor></p>}
   <dl>{row.detail.map((x,i)=><div key={i}><dt>{x.label}</dt><dd>{x.url?<SeoAnchor href={x.url} target="_blank" rel="noreferrer">{x.value}</SeoAnchor>:x.value}</dd></div>)}</dl>
   {row.kind==="keyword"&&row.keyword&&<Link className={s.more} href={"/opportunities?"+new URLSearchParams({view:"library",scope:"all",exact:"1",q:row.keyword,...(/^[A-Z]{2}$/.test(row.country)?{country:row.country}:{}),planWeek:week}).toString()}>查看原词表现 <ArrowRight size={14}/></Link>}
   {row.href&&<Link className={s.more} href={row.href}>打开原记录 <ArrowRight size={14}/></Link>}
  </section>
 </dialog>
}
function Traffic({range}:{range:Data["window"]}){
 const last=shift(range.laToday,-1);
 const past=range.start==="past", previous=!past&&range.start===range.current&&range.start>last;
 const start=past?shift(range.end,-6):previous?shift(range.start,-7):range.start;
 const end=previous?shift(range.start,-1):range.end<last?range.end:last;
 const query=start<=end?"&start="+start+"&end="+end:"";
 const {data,error,retry}=useReport<TrafficOverview>(query?"/api/seo/analytics?view=traffic-overview"+query:"");
 const compare=data?.comparison;
 const stats=[
  ["自然搜索会话",compare?.organicSessions],["自然搜索注册",compare?.organicRegistrations],
  ["全部会话",compare?.totalSessions],["全部注册",compare?.totalRegistrations]
 ] as const;
 return <section className={s.traffic}><div className={s.flex}><h2>流量与转化</h2>
   <Link className={s.more} href={"/?view=analysis"+query+"&planWeek="+range.start}>查看趋势 <ArrowRight size={14}/></Link></div>
   {!query?<p>该周还没有完整统计日。</p>:error?<p role="alert">流量数据未读到。<button onClick={retry}>重试</button></p>:!data?<p role="status">读取流量数据…</p>:<>
    {previous&&<p>当前周还没有完整统计日，以下为上一完整周。</p>}{past&&<p>以下为归档前最后一周。</p>}<p>GA4 · 洛杉矶时间 {data.start} – {data.end}{compare?" 对比 "+compare.previous.start+" – "+compare.previous.end:""}</p>
    <dl className={s.metrics}>{stats.map(([label,t])=><div key={label}><dt>{label}</dt><dd>{format(t?.current)}</dd>
      <dd className={s.hint}>{t?.current==null||t.previous==null?"缺少完整对比":"上期 "+format(t.previous)+" "+(t.current>t.previous?"+":"")+format(t.current-t.previous)}</dd></div>)}</dl>
    <p>会话按官网与控制台的会话来源统计。注册用户按首次来源去重，含无主机名的注册事件。未排除中国。缺少完整数据时显示 —。</p></>}
 </section>
}
function Overview({data,open}:{data:Data;open:(r:Row)=>void}){
 const week=data.window.start;
 const publish=data.published;
 return <>
 <div className={s.board}><div className={s.flex}><h2>每周计划</h2><div className={s.controls}>
    <Link className={s.more} href={"/opportunities?view=library&filter=heat&planWeek="+week}><HeatMark size={16}/>热门原词</Link>
    <Link className={s.more} href={"/library?view=plan&stage=research&planWeek="+week}>待核验调研</Link>
    <Link className={s.more} href={"/opportunities?view=library&planWeek="+week}><Library size={15}/>总词库</Link>
    <span>项目周</span></div></div>
  {(["keywords","backlinks"] as const).map(v=><Link className={s.group} key={v} href={paths[v]+"?planWeek="+week}>
    <b>{views[v]}</b>{data[v==="backlinks"?"links":"keywords"]?<Stats value={data[v==="backlinks"?"links":"keywords"]!}/>:<span>记录未读到</span>}<ChevronRight size={16}/>
  </Link>)}
 </div>
 <div className={s.flex}><h2>实际上线</h2><Link href={"/opportunities?section=assets&planWeek="+week} className={s.more}>页面记录 <ArrowRight size={14}/></Link></div>
 <dl className={s.metrics}>{[["新博客",publish?.blogs],["落地页",publish?.landings],["原页优化",publish?.refresh],["语言版本",publish?.languages]].map(([key,value])=><div key={key}><dt>{key}</dt><dd>{format(value as number|undefined)}</dd></div>)}</dl>
 <p className={s.hint}>按平台发布回执和网址去重。语言版本单列，草稿、重复回写与补链不算新博客。</p>
 <Traffic range={data.window}/>
 <div className={s.flex}><h2>需要处理</h2><Link className={s.more} href={"/opportunities?section=issues&planWeek="+week}>全部异常 <ArrowRight size={14}/></Link></div>
 {data.blocked==null?<p>异常记录未读到。</p>:<p className={s.hint}>{data.blocked} 项未解决 · {data.held} 篇审核通过，等待确认</p>}
 {data.due.map(r=><button key={r.id} className={s.alert} onClick={()=>open(r)}>{r.name}<ChevronRight size={16}/></button>)}
 </>;
}

export function WeeklyBoard({view,initialWeek,initialSection="",initialHot=false}:{view:View;initialWeek?:string;initialSection?:string;initialHot?:boolean}){
 const initial=period(initialWeek);
 const [week,setWeek]=useState(initial.start),[section,setSection]=useState(initialSection);
 const [text,setText]=useState(""),[query,setQuery]=useState(""),[status,setStatus]=useState(initialHot?"hot":"all"),[page,setPage]=useState(1);
 const [detail,setDetail]=useState<Row|null>(null);
 const params=new URLSearchParams({view,planWeek:week,section,q:query,status,page:String(page)});
 const {data,error,retry}=useReport<Data>("/api/seo/weekly?"+params);
 const lastDay=useRef(initial.today+initial.laToday);
 useEffect(()=>{
   const check=()=>{
     const clock=period();
     if(document.hidden||lastDay.current===clock.today+clock.laToday)return;
     lastDay.current=clock.today+clock.laToday;
     if(!new URLSearchParams(location.search).has("planWeek"))setWeek(clock.current);
     retry();
   };
   const timer=window.setInterval(check,60000);
   document.addEventListener("visibilitychange",check);
   return ()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",check);};
 },[retry]);
 const [weeks,setWeeks]=useState(()=>menuWeeks(initial.current,"",week));
 const current=data?.window.current||initial.current;
 const links=view==="backlinks",asset=section==="assets"||section==="inventory",issues=section==="issues";
 const active=view==="keywords"?"opportunities":view;
 useEffect(()=>{if(data)setWeeks(data.menu);},[data]);
 useEffect(()=>{const timer=setTimeout(()=>{setQuery(text);setPage(1);},220);return ()=>clearTimeout(timer);},[text]);
 function select(next:string,sub:string=section,write=true){
   setDetail(null);setStatus("all");setPage(1);setText("");setQuery("");setWeek(next);setSection(sub);
   if(write){const url=new URL(location.href);url.searchParams.set("planWeek",next);url.searchParams.delete("focus");
    if(sub)url.searchParams.set("section",sub);else url.searchParams.delete("section");
    history.pushState(null,"",url);}
 }
 useEffect(()=>{
   const onBack=()=>{const p=new URLSearchParams(location.search);select(period(p.get("planWeek")).start,p.get("section")||"",false);if(view==="keywords"&&p.get("focus")==="hot"&&!p.get("section"))setStatus("hot");};
   addEventListener("popstate",onBack);return ()=>removeEventListener("popstate",onBack);
 },[view]);
 const texts=links?["发布方与目标词","语言 · 市场","计划动作","计划日","状态"]:
   [asset?"页面标题":issues?"异常":"原始关键词","语言 · 市场",asset?"上线类型":"计划动作",asset?"上线日":"计划日","状态"];
 return <main className={s.shell}>
 <PageHeader active={active} planWeek={week}/>
   <div className={s.flex}><h1>{views[view]}</h1>
    <select className={s.mobile} value={week} aria-label="选择周计划" onChange={e=>select(e.target.value)}>
      {weeks.map(d=><option key={d} value={d}>{d!=="past"?d.slice(0,4)+" ":""}{display(d)}{current===d?" 当前周":""}</option>)}
    </select>
   </div>
   <div className={s.sub}>{full(week)}</div>
 <div className={s.layout}>
  <aside className={s.sidebar} aria-label="周计划">
    {weeks.map(d=><button type="button" key={d} aria-current={week===d?"date":undefined} title={full(d)} onClick={()=>select(d)}>
      {d==="past"&&<Archive size={15}/>}<span>{display(d)}</span>{d===current&&<small>当前周</small>}</button>)}
  </aside>
  <section className={s.content}>
   {view==="keywords"&&<div className={s.controls} aria-label="关键词视图">
    {[["","周计划"],["assets","上线页面"],["inventory","资产历史"],["issues","异常"]].map(([key,val])=><button key={key} aria-pressed={section===key} onClick={()=>select(week,key)}>{val}</button>)}
    <Link className={s.more} href={"/opportunities?view=library&planWeek="+week}><Library size={16}/>总词库</Link>
    <Link className={[s.more,s.hotLink].join(" ")} href={"/opportunities?tab=hotspots&planWeek="+week}><HeatMark size={16}/>热点与选题</Link>
    <Link className={s.more} href={"/opportunities?view=targets&planWeek="+week}>已确认目标</Link>
   </div>}
   {error?<p role="alert">{error}<button onClick={retry}>重试</button></p>:view==="overview"?(data?<Overview data={data} open={setDetail}/>:<p role="status">正在读取周计划…</p>):<>
   {links&&<div className={s.controls}><button aria-pressed={!section} onClick={()=>select(week,"")}>周计划</button><button aria-pressed={section==="unplanned"} onClick={()=>select(week,"unplanned")}>待排期 {format(data?.unplanned)}</button></div>}
   {view==="keywords"&&section==="inventory"&&<p className={s.hint}>截至所选周末，按网址展示最新可核版本。点开查看各次上线记录和关联原词，覆盖范围以平台留存回执为准。</p>}
   {view==="keywords"&&section==="archive"&&<p className={s.hint}>历史语种任务只保留记录，点击周计划返回。</p>}
   {view==="keywords"&&!section&&!!data?.archived&&<p className={s.hint}>另有 {data.archived} 条旧语种任务已保留，不计入制作。<Link className={s.more} href={"/opportunities?section=archive&planWeek="+week}>查看历史任务</Link></p>}
   {!asset&&section!=="unplanned"&&section!=="archive"&&<div className={s.summary}>{data?.counts?<Stats value={data.counts}/>:<span>{!data?"正在汇总…":"缺少有效记录"}</span>}</div>}
   <div className={s.toolbar}>
    <label><Search size={16}/><input type="search" aria-label="搜索计划" value={text} placeholder={links?"搜索发布方、原词或网址":asset?"搜索原词、标题或网址":"搜索原词、市场或动作"} onChange={e=>setText(e.target.value)}/></label>
    {!asset&&section!=="archive"&&<select aria-label="状态" value={status} onChange={e=>{
      setStatus(e.target.value);setPage(1);
      if(view==="keywords"&&!section){
        const url=new URL(location.href);
        if(e.target.value==="hot")url.searchParams.set("focus","hot");else url.searchParams.delete("focus");
        history.replaceState(null,"",url);
      }
    }}>
      {[["all","全部状态"],["open","待处理"],["active","进行中"],["review","待确认"],...(!links&&!issues?[["held","审核通过待确认"],["hot","热点与加推"]]:[]),["blocked","受阻"],["done","已完成"],["carry","顺延"]].map(([v,t])=><option key={v} value={v}>{t}</option>)}
    </select>}
    <span aria-live="polite">{data?data.total+" 项":"读取中…"}</span>
   </div>
   {data&&!data.counts?<p role="alert">该板块暂时无法读取。<button onClick={retry}>重试</button></p>:<div className={s.tableBox} aria-busy={!data}>
    <table className={s.table}><thead><tr>{texts.map(t=><th scope="col" key={t}>{t}</th>)}<th aria-label="详情"/></tr></thead>
    <tbody>{data?.rows.map(r=><tr key={r.id} onClick={()=>setDetail(r)}>
      <td><button type="button" onClick={()=>setDetail(r)}>{r.name}</button>{(links||asset)&&r.keyword&&<small>{r.keyword}</small>}{r.carried&&<small>从 {md(r.original)} 顺延</small>}</td>
      <td>{r.locale} · {r.country}{r.kind==="keyword"&&<small>原词 {r.queryLanguage||"待核"}</small>}</td>
      <td>{r.action}</td><td>{r.date?md(r.date):"待排期"}</td><td><span className={s.badge} data-level={r.level}>{r.status}</span></td><td aria-hidden="true"><ChevronRight size={16}/></td>
    </tr>)}</tbody></table>
    {!data&&<p className={s.empty} role="status">正在读取…</p>}
    {data&&!data.rows.length&&<p className={s.empty}>{query||status!=="all"?"没有符合筛选条件的记录。":"这周还没有记录。"}</p>}
   </div>}
   <div className={s.foot}>{links?<Link className={s.more} href={"/backlinks?view=all&planWeek="+week}>打开外链台账 <ArrowRight size={14}/></Link>:<span>点击任一行查看详情，切换板块保留所选周。</span>}
    {data&&data.total>data.size&&<div className={s.pager}><button disabled={data.index===1} onClick={()=>setPage(data.index-1)} aria-label="上一页"><ChevronLeft size={15}/></button>
      {data.index} / {Math.ceil(data.total/data.size)}<button disabled={data.index*data.size>=data.total} onClick={()=>setPage(data.index+1)} aria-label="下一页"><ChevronRight size={15}/></button></div>}
   </div></>}
  </section>
 </div>{detail&&<Detail row={detail} week={week} dismiss={()=>setDetail(null)}/>}</main>
}
