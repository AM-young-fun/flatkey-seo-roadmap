import { observationStamp } from "@/lib/reporting-clock";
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
export function EditorialMarker({item,detail=false,title}:{item?:Marker;detail?:boolean;title?:string}){
 if(!item)return null;
 const {channel,story}=item,Icon=icons[channel];
 return <>
  <span className={m.tag} data-kind={channel}><Icon size={13} aria-hidden="true"/>{title??l[channel]}</span>
  {item.expired?<span className={m.gap}>{l.expired}</span>:item.proofMissing?<span className={m.gap}>{l.waiting}</span>:null}
  {detail&&<div className={m.info}>
    {story&&<><p>{l.origin} · <SeoAnchor href={story.sourceUrl} target="_blank" rel="noreferrer">{l[story.origin]} ↗</SeoAnchor> · {item.burst?l.burst:l.extra}</p>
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
