"use client";

import {useEffect, useMemo, useState} from "react";
import {useSearchParams} from "next/navigation";
import {ArrowUpRight, ChevronLeft, ChevronRight, Filter, Search, X} from "lucide-react";
import type {DirectoryData, DirectoryRow} from "@/lib/work-directory";
import {directoryView, market, stageOf} from "@/lib/directory-view";
import {firstWeek} from "@/lib/weekly-board";
import {shiftDay} from "@/lib/seo-date-range";
import {PageHeader} from "./PageHeader";
import {FolderRow, fmt, Modal, StageTabs} from "./LibraryControls";
import Link from "./AppLink";
import {SeoAnchor} from "./SeoAnchor";
import s from "./KeywordLibrary.module.css";
import d from "./WorkDirectory.module.css";

type View=DirectoryData["view"];
const pageSize=25;
const clearFrom=(depth:number)=>Object.fromEntries(Array.from({length:5-depth},(_,i)=>["dir"+(i+depth),""]));
const reset={...clearFrom(0),stage:"",search:""};
function update(delta:Record<string,string>,replace=false) {
  const url=new URL(location.href);
  if(!("record" in delta)&&!("index" in delta))url.searchParams.delete("index");
  for (const [key,value] of Object.entries(delta)) {
    if(value)url.searchParams.set(key,value);
    else url.searchParams.delete(key);
  }
  if(url.href!==location.href)history[replace?"replaceState":"pushState"](null,"",url);
}

function Detail({r,work}:{r:DirectoryRow;work:boolean}){
  const links=[["来源页面",r.source],["实际链接",r.publishedUrl],["目标页面",r.url]] as const;
  return <div className={s.more}>
    <h2 dir="auto">{r.name}</h2>
    <div className={s.byline}>{r.action} · {market(r.country)} · {r.status}</div>
    <div className={s.info}>{work?[r.business,r.topic,r.intent].join(" › "):r.business}</div>
    <h3>关联原词</h3>
    {r.keywords.length?r.keywords.map(k=><p key={k} dir="auto">
      <Link href={"/library?"+new URLSearchParams({q:k,exact:"1",...(!["?","GLOBAL"].includes(r.country)?{country:r.country}:{})})} prefetch={false}>
        {k} <ArrowUpRight size={13}/>
      </Link>
    </p>):<p>未绑定原词</p>}
    {work&&<p>原词语言 {r.queryLanguage||"待核"} · 页面语言 {r.locale||"待核"}</p>}
    {r.original&&<p>{work?"原定日期":"首次记录"} {r.original}{r.carried?" · 顺延至 "+r.date:""}</p>}
    {links.map(([title,url])=>url&&<div className={s.binding} key={title}>
      <small>{title}</small>
      <SeoAnchor href={url} target="_blank" rel="noreferrer">{url} <ArrowUpRight size={13}/></SeoAnchor>
    </div>)}
    {r.href&&<div className={s.actions}><Link href={r.href} prefetch={false}>打开原记录 <ArrowUpRight size={15}/></Link></div>}
  </div>;
}

function Rows({work,rows}:{work:boolean;rows:DirectoryRow[]}) {
  const open=(r:DirectoryRow)=>update({record:r.id});
  return <table className={d.rows}>
    <thead><tr>{[work?"工作内容":"来源网站","关键词","业务与国家",work?"计划日期":"目标页面","状态"].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{rows.map(r=>{
      const target=r.url?new URL(r.url):null, src=r.publishedUrl||r.source;
      return <tr key={r.id} onClick={()=>open(r)}>
        <td><button dir="auto" onClick={event=>{event.stopPropagation();open(r)}}>{r.name}</button>
          <small>{work?r.action:src?new URL(src).hostname:r.action}</small></td>
        <td><span dir="auto">{r.keyword||"未绑定原词"}</span>
          {work?<small>{r.queryLanguage||"语种待核"} · {r.intent}</small>:r.keywords.length>1&&<small>另有 {r.keywords.length-1} 个原词</small>}</td>
        <td>{r.business}<small>{market(r.country)}</small></td>
        <td>{work?<>{r.date||"未排期"}{r.carried&&<small>从 {r.original} 顺延</small>}</>:
            target?<SeoAnchor href={target.href} target="_blank" rel="noreferrer" title={target.href} onClick={e=>e.stopPropagation()}>
              {target.pathname==="/"?target.hostname:target.pathname} <ArrowUpRight size={12}/></SeoAnchor>:"—"}</td>
        <td><span className={s.status} data-stage={stageOf(r)}>{r.status}</span></td>
      </tr>;
    })}</tbody>
  </table>;
}

function Content({data,query}:{data:DirectoryData;query:string}) {
  const [drawer,show]=useState(false);
  const p=new URLSearchParams(query);
  const work=data.view==="work";
  const {path,tree,counts,active,rows,total}=useMemo(()=>directoryView(data,new URLSearchParams(query)),[data,query]);
  const pages=Math.max(1,Math.ceil(rows.length/pageSize));
  const page=Math.min(pages,Math.max(1,Math.floor(Number(p.get("index")))||1));
  const selected=rows.find(r=>r.id===p.get("record"));
  const root=work?"全部工作":"全部外链";
  const label=work?"工作目录":"外链目录";
  const stages={all:"全部",pending:work?"待处理":"未上线",made:work?"已完成":"已上线",archived:"已归档"};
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
  const directory=<div className={s.tree}>
    <div className={s.treeHead}><b>{work?"选择工作":"业务与国家"}</b><button onClick={()=>update(reset)}>重置</button></div>
    <button className={s.rootButton} aria-pressed={!path.length} onClick={()=>update(clearFrom(0))}>
      <span>{root}</span><small>{fmt(total)}</small>
    </button>
    <div className={s.dirList}>{folders(0)}</div>
    {drawer&&<button className={s.apply} onClick={()=>show(false)}>查看 {fmt(rows.length)} 条记录</button>}
  </div>;
  const placeholder=work?"搜索任务或关键词":"搜索来源、关键词或目标页";
  return <div className={s.layout}>
    <aside className={s.side} aria-label={label}>{directory}</aside>
    <section className={s.panel}>
      <StageTabs label={work?"任务状态":"外链状态"} choices={stages} active={active} counts={counts}
        change={stage=>update({stage:stage==="all"?"":stage})}/>
      <div className={s.toolsRow}>
        <div className={s.crumbs}>
          <button className={s.mobile} onClick={()=>show(true)}><Filter size={15}/>目录</button>
          {path.length?path.map((part,i)=><button key={i} onClick={()=>update(clearFrom(i))}>{part.title}<X size={12}/></button>):<b>{root}</b>}
        </div>
        <div className={s.filters}>
          <label><Search size={16}/><input aria-label={placeholder} type="search" placeholder={placeholder} maxLength={500}
            value={p.get("search")||""} onChange={event=>update({search:event.target.value},true)}/></label>
        </div>
      </div>
      {!rows.length?<div className={s.loader}>没有符合条件的记录。<button className={s.textLink} onClick={()=>update(reset)}>重置筛选</button></div>:
        <Rows work={work} rows={rows.slice((page-1)*pageSize,page*pageSize)}/>}
      <div className={s.footer}><span>{fmt(rows.length)} 条记录</span>
        {pages>1&&<div className={s.pager}>
          <button aria-label="上一页" disabled={page<=1} onClick={()=>update({index:String(page-1)})}><ChevronLeft size={16}/></button>
          {page} / {pages}
          <button aria-label="下一页" disabled={page>=pages} onClick={()=>update({index:String(page+1)})}><ChevronRight size={16}/></button>
        </div>}
      </div>
    </section>
    {drawer&&<Modal label={label} close={()=>show(false)}>{directory}</Modal>}
    {selected&&<Modal label={work?"任务详情":"外链详情"} wide close={()=>update({record:""},true)}>
      <Detail r={selected} work={work}/>
    </Modal>}
  </div>;
}

export function WorkDirectory({view,planWeek}:{view:View;planWeek?:string}){
  const search=useSearchParams();
  const work=view==="work";
  const week=work?(search.get("planWeek")||planWeek||"all"):"all";
  const [data,setData]=useState<DirectoryData|null>(null);
  const [error,setError]=useState(""), [retry,refresh]=useState(0);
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
  return <main className={s.shell}>
    <PageHeader active={view} planWeek={work?week:planWeek}/>
    <div className={s.canvas}>
      <header className={s.heading}>
        <div><h1>{work?"工作任务":"外链库"}</h1>
          <div className={s.sub}>{work?"选择工作，再按国家、分类、话题和意图查看任务。":"按业务、国家和关键词查看来源与目标页面。"}</div>
        </div>
        {work&&data&&<select aria-label="选择周次" className={s.period} value={week} onChange={e=>update({...reset,planWeek:e.target.value})}>
          <option value="all">全部周次</option>
          {data.menu.map(value=><option key={value} value={value}>{value==="past"?firstWeek+" 以前":(value===data.current?"当前周 · ":"")+value+" ~ "+shiftDay(value,6)}</option>)}
        </select>}
      </header>
      {error===url?<div className={s.warning} role="alert">读取失败，请重试。<button onClick={()=>{setError("");refresh(x=>x+1)}}>重试</button></div>:
        !ready?<div className={s.loader} role="status">正在读取…</div>:<>
          {data.warnings.length>0&&<p className={s.warning}>{data.warnings.join(" · ")}</p>}
          <Content data={data} query={search.toString()}/>
        </>}
    </div>
  </main>;
}
