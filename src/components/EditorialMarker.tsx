import {Activity, CalendarDays, Files, Layers, RefreshCw, Zap} from "lucide-react";
import {loopLabels as l} from "@/lib/loop-labels";
import type {Marker,Channel} from "../../scripts/lib/flatkey-signals.cjs";
import Link from "./AppLink";
import { SeoAnchor } from "./SeoAnchor";
import m from "./EditorialMarker.module.css";
export const channels:Channel[]=["regular","planned_hotspot","planned_model_series","rapid_hotspot","refresh"];
const icons={regular:Files,planned_hotspot:Activity,planned_model_series:Layers,rapid_hotspot:Zap,refresh:RefreshCw,tool:CalendarDays,unverified:CalendarDays};
const format=(v:string)=>new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",dateStyle:"medium",timeStyle:"short"}).format(new Date(v));
export const planHref=(week?:string,params:Record<string,string>={})=>"/library?"+new URLSearchParams({view:"plan",...(week?{planWeek:week}:{}),...params});
export function LibrarySwitch({week,plan=false}:{week?:string;plan?:boolean}){
 const date=week&&/^\d{4}-\d\d-\d\d$/.test(week)?week:undefined;
 return <nav className={m.switch} aria-label="总词库">
   <Link href={"/library"+(date?"?planWeek="+date:"")} aria-current={plan?undefined:"page"}>{l.words}</Link>
   <Link href={planHref(week)} aria-current={plan?"page":undefined}>{l.plan}</Link>
   <Link href="/competitors">{l.competitors}</Link>
 </nav>;
}
export function EditorialMarker({item,detail=false}:{item?:Marker;detail?:boolean}){
 if(!item)return null;
 const {channel,story}=item,Icon=icons[channel];
 return <>
  <span className={m.tag} data-kind={channel}><Icon size={13} aria-hidden="true"/>{l[channel]}</span>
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
export function ChannelPicker({items,value,onChange}:{items:{marker?:Marker}[];value:string;onChange:(v:string)=>void}){
 return <div className={m.filter} role="group" aria-label={l.plan}>
  {(["",...channels] as const).map(k=><button type="button" key={k} aria-pressed={value===k}
    onClick={()=>onChange(k)} data-kind={k}>{k?l[k]:l.all} <b>{k?items.filter(i=>i.marker?.channel===k).length:items.length}</b></button>)}
 </div>;
}
