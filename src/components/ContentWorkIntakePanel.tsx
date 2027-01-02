"use client";
import {useEffect,useState} from "react";
import Link from "./AppLink";
import type {ContentIntake} from "@/lib/content-work-intake";
import {loopLabels} from "@/lib/loop-labels";
import s from "./KeywordLibrary.module.css";

type Row=ContentIntake & {taskHref:string|null;buckets:Record<string,boolean>};
type Packet={site:string;day:string;rows:Row[];capped:boolean;local?:boolean};
const filters={all:"全部",newToday:"今日新增",dueToday:"今日到期",deferredToday:"历史顺延",overdue:"逾期",preapproved:loopLabels.preapproved,claimed:"已领取",review:"待审核",missing:"待核实"};
const gaps:Record<string,string>={"primary-query-unverified":"原词待核","market-unverified":"市场待核","query-language-unverified":"语种待核",
  "target-unverified":"目标页待核","keyword-membership-unverified":"关键词入库待核","carry-reason-unverified":"顺延原因待核","admission-evidence-unverified":"入组证据待核"};
const stages:Record<string,string>={planned:"待排期",ready:"待领取",researching:"调研中",drafting:"制作中",optimizing:"优化中",approved:"审核通过",assigned:"已关联原制作单",blocked:"受阻",failed:"失败",published:"已上线",verified:"已上线",observing:"观察中",cancelled:"已取消"};
const stamp=(at:string|null)=>at?new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",dateStyle:"short",timeStyle:"short"}).format(new Date(at)):"—";
export function ContentWorkIntakePanel({site}:{site:string}) {
  const [open,setOpen]=useState(false),[data,setData]=useState<Packet|null>(null),[error,setError]=useState(false);
  const [day,setDay]=useState(""),[filter,setFilter]=useState("all"),[source,setSource]=useState("");
  useEffect(()=>{
    if(!open)return;
    const controller=new AbortController();
    fetch("/api/seo/content-intake?"+new URLSearchParams({site,view:"schedule",...(day?{day}:{})}),{signal:controller.signal,cache:"no-store"})
      .then(async r=>{if(!r.ok)throw Error("read");return r.json() as Promise<Packet>;})
      .then(d=>{if(!controller.signal.aborted){setData(d);setError(false);}})
      .catch(()=>{if(!controller.signal.aborted){setData(null);setError(true);}});
    return ()=>controller.abort();
  },[open,site,day]);
  const current=data?.site===site && (!day || data.day===day)?data:null;
  const rows=(current?.rows??[]).filter(r=>(filter==="all"||r.buckets[filter])&&(!source||r.sources.some(s=>s.tag===source)));
  const tags=[...new Set(current?.rows.flatMap(r=>r.sources.map(s=>s.tag))??[])].sort();
  return <details style={{minWidth:0,maxWidth:"100%"}} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>内容任务</summary>
    {open&&<section aria-label="内容任务">
      <div className={s.actions} style={{display:"flex",flexWrap:"wrap",gap:12}}>
        {current?.local&&<small>本地快照</small>}
        <label>日期 <input type="date" value={day||current?.day||""} onChange={e=>setDay(e.target.value)}/></label>
        <label>来源 <select value={source} onChange={e=>setSource(e.target.value)}><option value="">全部</option>{tags.map(t=><option key={t}>{t}</option>)}</select></label>
        <label>制作状态 <select value={filter} onChange={e=>setFilter(e.target.value)}>{Object.entries(filters).map(([v,label])=><option value={v} key={v}>{label}</option>)}</select></label>
      </div>
      {error?<p role="alert">读取失败，请重试。</p>:!current?<p role="status">正在读取…</p>:<>
        {current.capped&&<p role="status">仅显示部分记录</p>}
        <div style={{overflowX:"auto"}}><table>
          <thead><tr><th>原任务</th><th>关键词</th><th>来源</th><th>原定日期</th><th>执行日期（北京时间）</th><th>状态</th></tr></thead>
          <tbody>{rows.map(r=><tr key={r.id}>
            <td>{r.taskHref?<Link prefetch={false} href={r.taskHref}>{r.originalTaskId}</Link>:r.originalId}</td>
            <td>{r.primary||"原词待核"}<small style={{display:"block"}}>{[r.country,r.language].filter(Boolean).join(" · ")}</small>{r.secondary.length>0&&<small style={{display:"block"}}>{r.secondary.join(" · ")}</small>}</td>
            <td><details><summary>{[...new Set(r.sources.map(s=>s.tag))].join(" · ")}</summary>{r.sources.map(s=><div key={s.tag+s.ref}><b>{s.label||s.tag}</b><small>{s.ref}</small><div>来源时间 <time>{stamp(s.eventKind==="reconciliation"?null:s.eventAt)}</time></div><div>入库时间 <time>{stamp(s.intakeAt)}</time></div></div>)}</details></td>
            <td>{r.originalDate||"—"}</td><td>{r.dueDate||"—"}{r.carryReason&&<p>{r.carryReason}</p>}</td>
            <td>{r.buckets.review?"待审核":r.buckets.claimed?"已领取":r.buckets.preapproved?loopLabels.preapproved:r.status==="research"?stages.researching:stages[r.status]??"状态待核"}{r.buckets.missing&&<ul>{r.missing.map(g=><li key={g}>{gaps[g]??"待核实"}</li>)}</ul>}</td>
          </tr>)}</tbody>
        </table></div>
        {!rows.length&&<p role="status">没有数据</p>}
      </>}
    </section>}
  </details>;
}
