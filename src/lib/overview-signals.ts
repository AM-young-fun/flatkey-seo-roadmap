import { observationDay } from "./reporting-clock";
import { activeHotspotPriority } from "../../scripts/lib/seo-hotspot-priority.cjs";
import { validateStory } from "../../scripts/lib/flatkey-signals.cjs";
import { seoToday, shiftDay, type DateRange } from "./seo-date-range";
import { weeklyAssignments } from "./overview-progress";
import { userCancelled } from "./flatkey-target";
import type { SeoLoopStored } from "./seo-loop";
import type { Signal } from "./seo-signals";

type Row = {
  title:string; date:string; href:string; displayDate?:string;
  kind:"hot"|"lead"|"model"|"planned"|"series";
  status:"verified"|"pending"|"done"|"scheduled"|"research"|"assigned"|"drafting"|"review"|"held"|"blocked"|"preapproved";
  country?:string;
};
type Inputs=Parameters<typeof weeklyAssignments>;
type Signals={
  tasks?:{index:number;id:string;week:string;status:string;version:number}[];
  referenceAhrefs?:Extract<Signal,{channel:"ahrefs"}>|null;
  previousRanks?:Extract<Signal,{channel:"ahrefs"}>|null;
  previousAhrefs?:Extract<Signal,{channel:"ahrefs"}>|null;
  ahrefs:Extract<Signal,{channel:"ahrefs"}>|null;
  ctr:Extract<Signal,{channel:"ctr"}>|null;
  topics:Extract<Signal,{channel:"topics"}>[];
  loops:SeoLoopStored[];
  missing:string[];
};
export function buildSignals(range:DateRange,snapshot:Inputs[1],panel:Inputs[2],sources:Signals,now=new Date()){
  // The overview's selected execution week is the only display scope.  The
  // previous rolling seven-day window made a new Friday show Thursday's old
  // topics under the new week header.  Future days remain naturally empty
  // because every source record is still bounded by its observed date.
  const executionWeek="current" in range;
  const today=seoToday(now);
  const day=executionWeek && range.end<today?range.end:today;
  const asOf=day<today?new Date(day+"T23:59:59.999+08:00"):now;
  const start=executionWeek ? range.start : shiftDay(day,-6);
  const end=executionWeek ? range.end : day;
  const rows:Row[]=[],keys=new Set<string>();
  const add=(row:Row,key:string)=>{
    if(row.date<start||row.date>end||row.date>day||keys.has(key))return;
    rows.push(row);
    keys.add(key);
  };
  const tasks=new Map((snapshot?.tasks??[]).map(t=>[t.id,t]));
  for(const task of tasks.values()){
    if(task.siteDomain!=="flatkey.ai"||task.deletedAt||task.loopWork?.withdrawn||userCancelled(task))continue;
    const active=activeHotspotPriority(task,asOf);
    if(active&&Date.parse(active.expiresAt)>+asOf){
      add({title:task.keyword||task.title,date:seoToday(new Date(active.at)),displayDate:observationDay(active.at),href:"/opportunities?tab=hotspots",
        kind:"hot",status:"verified"},"event:"+active.eventKey);
    }
  }
  const {week,assignments,preapprovedIds}=weeklyAssignments(range,snapshot,panel,asOf);
  for(const slot of week?.slots??[]){
    const o=slot.order;
    if(!o||!["extra","rapid"].includes(o.lane)||slot.gpuDeferred||slot.kind==="tool")continue;
    const entry=assignments.get(o.id);
    if(!entry && o.state!=="research" || o.story&&!validateStory(o,asOf)||!o.story&&o.lane==="rapid")continue;
    const kind=o.story?.kind==="rapid_hotspot"?"hot":o.story?.kind==="planned_hotspot"||o.japanApproval||o.flexApproval?"planned":"series";
    const date=o.story?seoToday(new Date(o.story.eventAt||o.story.observedAt)):o.date;
    const preapproved=preapprovedIds.includes(o.id);
    const href="/library?"+new URLSearchParams({view:"plan",planWeek:range.start,stage:preapproved?"preapproved":entry?"all":"research",
      ...(entry?{channel:entry.channel}:{record:o.taskId||o.id})});
    const status=entry?.done?"done":preapproved?"preapproved":entry&&o.state==="research"?"scheduled":o.state;
    add({title:o.keyword||o.title,country:o.country,date,href,kind,...(o.story?{displayDate:observationDay(o.story.eventAt||o.story.observedAt)}:{}),status},
      o.story?.eventId?"event:"+o.story.eventId:"order:"+o.id);
  }
  for(const src of sources.topics)for(const item of src.items)
    add({title:item.title,date:item.date,href:item.sourceUrl,kind:"lead",status:"pending"},"lead:"+item.title.trim().toLowerCase());
  for(const loop of sources.loops){
    const {id,day:date,actions}=loop.report;
    if(!/^seo-loop-\d{8}-(?:models(?:-\d+)?|hotspot-\d{2})$/.test(id)||Date.parse(loop.publishedAt)>+now)continue;
    for(const a of actions){
      if(!a.url||!/^https:\/\/flatkey\.ai\/models\/[a-zA-Z0-9._~-]+$/.test(a.url))continue;
      const task=tasks.get(loop.taskLinks?.[a.id]||a.taskId||"");
      if(task&&(task.deletedAt||task.loopWork?.withdrawn||userCancelled(task)))continue;
      add({title:a.title,date,href:"/results?view="+(id.includes("-models")?"work":"hot")+"&report="+encodeURIComponent(id),
        kind:"model",status:task?.status==="verified"?"verified":task?"scheduled":"pending"},"model:"+a.url);
    }
  }
  const priority={hot:0,lead:1,planned:2,model:3,series:4};
  rows.sort((a,b)=>priority[a.kind]-priority[b.kind]||b.date.localeCompare(a.date));
  const current=sources.ahrefs, prior=sources.previousAhrefs;
  const ahrefs=current && current.day>=start && current.day<=day ? current : null;
  const comparable=ahrefs?.overviewObservedAt && prior?.overviewObservedAt &&
    prior.day===shiftDay(ahrefs.day,-7) && prior.urUrl===ahrefs.urUrl && prior.source!==ahrefs.source &&
    observationDay(prior.overviewObservedAt)===shiftDay(observationDay(ahrefs.overviewObservedAt),-7) &&
    Date.parse(prior.overviewObservedAt)<Date.parse(ahrefs.overviewObservedAt);
  const previousMetrics=comparable?prior.metrics:null;
  const historical="current" in range && range.start!==range.current;
  const reference=sources.referenceAhrefs;
  const referenceAhrefs=!ahrefs && reference && reference.day<start &&
    Date.parse(reference.observedAt)<=+asOf ? reference : null;
  const ranks=sources.previousRanks??prior;
  const previousRanks=ahrefs?.rankings && ranks?.rankings && ranks.day<ahrefs.day &&
    ahrefs.source!==ranks.source && observationDay(ranks.observedAt)<observationDay(ahrefs.observedAt)
    ? {day:ranks.day,observedAt:ranks.observedAt,rankings:ranks.rankings} : null;
  return {previousRanks,referenceAhrefs,start,day,asOf:asOf.toISOString(),topics:rows,missing:sources.missing,ahrefs,previousMetrics,
    ctr:historical?null:sources.ctr,tasks:historical?[]:sources.tasks??[]};
}
export type OverviewSignals=ReturnType<typeof buildSignals>;
