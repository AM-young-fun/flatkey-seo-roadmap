import { observationStamp } from "@/lib/reporting-clock";
import Link from "./AppLink";
import type { weeklyAssignments } from "@/lib/overview-progress";
import {Activity, CalendarDays, Files, Layers, RefreshCw, Zap} from "lucide-react";
import {loopLabels as l} from "@/lib/loop-labels";
import type {Marker,Channel} from "../../scripts/lib/flatkey-signals.cjs";
import { matchesChannel,taskChannel,taskTypes } from "@/lib/directory-view";
import type { DirectoryRow } from "@/lib/work-directory";
import { SeoAnchor } from "./SeoAnchor";
import m from "./EditorialMarker.module.css";
export const channels:Channel[]=["regular","planned_hotspot","planned_model_series","rapid_hotspot","refresh"];
const icons={regular:Files,planned_hotspot:Activity,planned_model_series:Layers,rapid_hotspot:Zap,refresh:RefreshCw,tool:CalendarDays,unverified:CalendarDays};
const format=(v:string)=>observationStamp(v);
export const planHref=(week?:string,params:Record<string,string>={})=>"/library?"+new URLSearchParams({view:"plan",...(week?{planWeek:week}:{}),...params});
type Schedule=NonNullable<ReturnType<typeof weeklyAssignments>["schedule"]>;
export function WeeklyPositions({counts,selected,summary=false}:{counts:Schedule;selected?:number;summary?:boolean}){
 const f=counts.fixed;
 if(!f)return null;
 const capacity = [l.extra,f.capacity] as const;
 const selectedCount = ["选词",selected??"待核"] as const;
 const registered = ["已登记",f.registered] as const;
 const remaining = ["未登记",f.capacity-f.registered] as const;
 const ready = [["正式可执行排期",f.executable],["当天可领取",f.today]] as const;
 const delivery = [["制作中",f.drafting],["已交付",f.delivered],["已验收",f.accepted]] as const;
 const shown = summary
   ? [capacity, ...ready, registered, remaining, ...delivery]
   : [capacity, selectedCount, registered, remaining, ...ready, ...delivery];
 return <dl className={m.positions} aria-label={l.extra} data-summary={summary || undefined}>
   {shown.map(([name,n])=><div key={name}><dt>{name}</dt><dd>{n}</dd></div>)}
 </dl>;
}
export function EditorialCounts({start,counts:c,separatePlan=false}:{start:string;counts:Schedule;separatePlan?:boolean}){
 const channels=[
   ["regular",l.regular,c.regular,c.regularTarget],
   ["trending",l.planned_hotspot,c.planned,c.plannedTarget],
   ["refresh",l.refresh,c.refresh,c.refreshTarget],
   ["rapid_hotspot",l.rapid_hotspot,c.rapid,"不限篇数"],
 ] as const;
 return <>
   {channels.filter(([channel])=>!separatePlan||channel==="rapid_hotspot").map(([channel,label,value,target])=><Link key={channel} prefetch={false} href={planHref(start,{channel,stage:"all"})}>
     {label} <strong>{value}</strong> {typeof target==="number"?"/":"·"} {target}</Link>)}
   {c.dailyTopicMap ? <span title={c.dailyTopicMap.days.map(d=>d.date+"　"+(c.dailyTopicMap?.known?d.selected:"待核")+" / 2").join("\n")}>
     自有 TopicMap 选题 · 每日 2 篇 <strong>{c.dailyTopicMap.known?c.dailyTopicMap.selected:"待核"}</strong> / {c.dailyTopicMap.target}
   </span> : <span>自有 TopicMap 固定选题 <strong>{Math.min(2,c.topicMap)}</strong> / 2</span>}
   {!separatePlan && <Link prefetch={false} href={planHref(start,{stage:"preapproved"})}>{l.preapproved} <strong>{c.preapproved}</strong></Link>}
   {(!separatePlan || !c.fixed) && <>
     <span>正式可执行排期 <strong>{c.executable}</strong></span>
     <span>当天可领取 <strong>{c.today}</strong></span>
   </>}
   <span>已交稿 <strong>{c.drafted}</strong></span>
   {c.held>0 ? <Link href={planHref(start,{stage:"approval"})}>{l.approval} <strong>{c.held}</strong></Link>
      : !separatePlan && <span>{l.approval} <strong>{c.held}</strong></span>}
   <span>已发布 <strong>{c.published}</strong></span>
   {(!separatePlan || !c.fixed) && <span>已验收 <strong>{c.accepted}</strong></span>}
 </>;
}
export function EditorialMarker({item,detail=false,title}:{item?:Marker;detail?:boolean;title?:string}){
 if(!item)return null;
 const {channel,story}=item,Icon=icons[channel];
 return <>
  <span className={m.tag} data-kind={channel}><Icon size={13} aria-hidden="true"/>{title??l[channel]}</span>
  {item.expired?<span className={m.gap}>{l.expired}</span>:item.proofMissing?<span className={m.gap}>{l.waiting}</span>:null}
  {detail&&<div className={m.info}>
    {story&&<><p>{l.origin} · {story.originCountry && <>{story.originCountry} · </>}<SeoAnchor href={story.sourceUrl} target="_blank" rel="noreferrer">{l[story.origin]} ↗</SeoAnchor> · {item.burst?l.burst:l.extra}</p>
     {story.eventAt&&<p>{l.eventAt} · {format(story.eventAt)}</p>}
     <p>{l.checkedAt} · {format(story.observedAt)} · {l.expires} · {format(story.expiresAt)}</p>
     <p>{l.timeNote}</p></>}
    <details><summary>{l.evidence}</summary><code>{item.orderId}</code><code>SHA-256 · {item.sourceHash}</code>
     {story&&<><code>{l.intentProof} · {story.marketHash}</code><code>{l.research} · {story.researchHash}</code></>}</details>
  </div>}
 </>;
}
export function TaskBadge({row,detail=false}:{row:DirectoryRow;detail?:boolean}){
 const kind=taskChannel(row);
 const title=kind?taskTypes[kind]:undefined;
 return row.marker?<EditorialMarker item={row.marker} detail={detail} title={title}/>:
   <span className={m.tag} data-kind={kind}>{title||row.action}</span>;
}

export function ChannelPicker({items,value,onChange}:{items:DirectoryRow[];value:string;onChange:(v:string)=>void}){
 const choices:Record<string,string>={"":l.all+"类型",...taskTypes};
 if(value==="planned_hotspot"||value==="planned_model_series")choices[value]=l[value];
 return <div className={m.filter} role="group" aria-label="工作类型">
  {Object.entries(choices).map(([k,label])=>{
    const count=items.filter(i=>matchesChannel(i,k)).length;
    return !count&&k&&k!==value?null:<button type="button" key={k} aria-pressed={value===k}
      onClick={()=>onChange(k)} data-kind={k}>{label} <b>{count}</b></button>;
  })}
 </div>;
}
