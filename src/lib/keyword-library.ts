import {editorialLabels as copy} from "./editorial-labels";
import {loopLabels} from "./loop-labels";
import {blogReadbackSchema} from "./blog-readback";
import {weeklyAssignments} from "./overview-progress";
import {executionMap,managed,editorialReady,JP_FROM} from "../../scripts/lib/flatkey-weekly.cjs";
import {toolNeedsResearch} from "../../scripts/lib/flatkey-tool-day.cjs";
import {pendingNewPage,userCancelled} from "./flatkey-target";
import {createHash} from "node:crypto";
import type { KeywordDay } from "../../scripts/lib/keyword-day.cjs";
import { shift, validDay } from "../../scripts/lib/keyword-day.cjs";
import type { LibrarySite } from "./keyword-library-sites";
import type { PlatformPanel } from "./platform-snapshot";
import { researchEntries } from "./competitor-view";
import type { AnalyticsObservation } from "./seo-analytics";
import { clusterDomainForProperty } from "./seo-cluster-sites";
import type { GrowthTarget } from "./growth-types";
import type { ReviewSnapshot as WorkflowSnapshot } from "./flatkey-editorial";
import { blogPage, editorialState } from "./flatkey-editorial";
import { seoToday, workWeekDateRange } from "./seo-date-range";
import { classify, countryCode, countryLabel } from "./keyword-topics";

import {displayOrder,type Marker} from "../../scripts/lib/flatkey-signals.cjs";
export type Measure = { impressions: number; clicks: number; position: number; days: number };
export type Series = (Measure | null)[];
export type Signal = "growth" | "hot" | "steady" | "opportunity";
export type Stage = "pending" | "made" | "discovered" | "cancelled" | "research" | "deferred";
export type Delivery = "none" | "draft" | "reviewed" | "published";
export type TermSignal = { hot: boolean; growth: boolean; steady: boolean; opportunity: boolean };
type Binding = { taskId: string; url: string; version: string; language: string; state: string; date: string; need: string; taskLink?: boolean; previous?: boolean; cancelled?: boolean; followup?: boolean;
  research?: { volume: number | null; difficulty: number | null; observedAt: string };
  review?: { reviewedAt: string; topTen: number; openedFirstFive: number; duplicateCount: number };
};
type Target = Pick<GrowthTarget,"keyword"|"country"|"site"|"wordLanguage"|"language"|"languageStatus"|"topicId"|"topicName"|
  "publishedUrls"|"plannedUrls"|"taskIds"|"rank"|"rankSource"|"rankUrl"|"checkedAt"|"membership"> &
  Partial<Pick<GrowthTarget,"pageState"|"keywordId"|"maintenancePublishedUrls"|"sourceActive">>;
export type KeywordPlan = {
  id: string; weekStart: string; status: string; taskIds: string[]; version?: number; updatedAt?: string;
  targets?: {cadence?:string; executionRange?:{start:string; end:string}; landing?:number};
};
type ContentEvidence = {
  basis:"plan"|"assignment"|"publication"|"history"|"inventory"|"review";
  deferred?:boolean;
  version?:string;
  scheduledDate?:string;
  tool?:boolean;
  marker?:Marker; taskId:string; url:string; date:string; planId?:string; week?:string; originalWeek?:string; status?: string; rewrite?: boolean;
};
export type Source = {
  site?: LibrarySite;
  knowledge?: PlatformPanel|null;
  projection?: Pick<WorkflowSnapshot,"tasks"|"publications">;
  pageDays?: Extract<AnalyticsObservation,{kind:"gsc-page-queries"}>[];
  targets: Target[]; topics?: { topicId: string; name: string; site: string }[]; asOf: string | null;
  plans?: KeywordPlan[];
  signals?: { site?: string; country: string; query: string; queryLanguage: string | null }[];
  drafts?: { country: string; query: string; queryLanguage: string; language: string; taskId: string; version: string; url: string; need: string; state?: string; observedAt?: string; reviewDigest?: string | null }[];
};
type QueryRank = { rank: number; checkedAt: string; url: string };
type Identity = {
  languages: Set<string>; catalogLanguages: Set<string>; languagesFrom: Set<string>; topicNames: Map<string,string>;
  businesses: Set<string>; termIds: Set<string>; planned: Set<string>; pendingPages: Set<string>; delivered: Set<string>; bindings: Map<string,Binding>;
  ranks: QueryRank[]; catalog: boolean; mismatch: boolean;
  drafts: Map<string,{at:number; reviewed:boolean; url:string}>;
  evidence: ContentEvidence[];
};
type CompetitorEvidence = {
  id:string|null; taskLink:boolean; queryLanguage:string|null; pageUrl:string; relatedPages:string[]; volume:number|null;
  difficulty:number|null; metricDate:string|null; reviewedAt:string|null; organic:number|null; analysis:number|null;
};
export type Term = {
  research?: CompetitorEvidence[];
  id: string; text: string; country: string; category: string; topic: string; intent: string;
  language: string; conflict: boolean; savedTopic: boolean; savedCategory: boolean;
  stats: Measure | null; weeks: Series; signals: TermSignal; pages: Map<string,Map<string,Measure>>;
  recorded: boolean; mismatch: boolean; source: Identity | null; stage: Stage; delivery: Delivery;
  marker?:Marker; plannedWeek?: string; plannedDate?: string; planRecord?:{week:string;id:string};
  priority?: {id:string; text:string; before:Measure; after:Measure; rank:number};
};
type Initial = Pick<Term,"text"|"country"|"weeks"|"pages"|"source">;
export type Library = {
  site: LibrarySite;
  terms: Term[]; end: string | null; start: string | null; dates: string[]; missing: string[];
  traffic?: {start:string;end:string;timezone:string;daily:{date:string;sessions:number|null;clicks:number|null;impressions:number|null}[]};
  planWeeks:string[];
  observed: string | null; catalogAt: string | null; warnings: string[]; local: boolean;
  historyDeferred?:boolean;
};
const key = (c:string, q:string) => JSON.stringify([c,q]);
export const baseUrl = (s:string) => s.split("#",1)[0];
function owned(site: LibrarySite, s?: string | null) {
  if (!s) return "";
  try {
    const u = new URL(s);
    return ["https:","http:"].includes(u.protocol) && !u.username && !u.password && !u.port &&
      (u.hostname === site || u.hostname === "www." + site ||
        site === "flatkey.ai" && u.hostname.endsWith(".flatkey.ai")) ? s : "";
  } catch { return ""; }
}
export function sum(values: Iterable<Measure | null>): Measure | null {
  let clicks = 0, impressions = 0, weighted = 0, days = 0;
  for (const row of values) if (row) {
    clicks += row.clicks; impressions += row.impressions; weighted += row.position * row.impressions; days += row.days;
  }
  return impressions > 0 ? { clicks, impressions, position: weighted / impressions, days } : null;
}
export function trend(weeks: Series, stats: Measure | null): TermSignal {
  const a = weeks[2], b = weeks[3];
  return {
    hot: Boolean(a && b && a.impressions >= 20 && b.impressions >= 50 && b.impressions - a.impressions >= 30 &&
      b.impressions * 2 >= a.impressions * 3),
    growth: Boolean(a && b && a.clicks >= 5 && b.clicks - a.clicks >= 5 && b.clicks * 10 >= a.clicks * 13 && b.position - a.position <= 1),
    steady: Boolean(stats && stats.clicks >= 20 && weeks.length === 4 && weeks.every(w => w && w.clicks >= 2)),
    opportunity: Boolean(stats && stats.impressions >= 10 && stats.position >= 5 && stats.position <= 30 && stats.clicks === 0)
  };
}
export function hasHeat(row: Pick<Term,"signals">) {
  return row.signals.hot || row.signals.growth || row.signals.steady;
}
function identity(row: Initial): Identity {
  return row.source ??= {
    languages: new Set(), catalogLanguages: new Set(), languagesFrom: new Set(), topicNames: new Map(), businesses: new Set(),
    termIds: new Set(), planned: new Set(), pendingPages: new Set(), delivered: new Set(), bindings: new Map(), ranks: [], catalog: false, mismatch: false, drafts:new Map(), evidence:[],
  };
}
function explicitLanguage(lang: string | null | undefined):lang is string {
  return !!lang && !/^(?:unknown|und|mul|zxx|zzz)(?:$|[-_])/i.test(lang) &&
    /^[a-z]{2,3}(?:[-_][a-zA-Z]{2,4})?$/.test(lang);
}
function setLanguage(entry: Identity, lang: string | null | undefined, source: string) {
  if (!explicitLanguage(lang)) return;
  entry.languages.add(lang); entry.languagesFrom.add(source);
}
function bind(entry: Identity, binding: Binding) {
  const k = JSON.stringify([binding.taskId, binding.url, binding.version, binding.state]);
  entry.bindings.set(k,binding);
  if (binding.taskId) entry.termIds.add(binding.taskId);
}
const draftKey = (id:string, language?:string | null) => JSON.stringify([id,language==="en"?"en-US":language]);
function deliveryOf(src:Identity | null):Delivery {
  if (src?.delivered.size) return "published";
  if (!src?.drafts.size) return "none";
  return [...src.drafts.values()].some(d=>d.reviewed) ? "reviewed" : "draft";
}
function contentUrl(site:LibrarySite,value?:string|null) {
  const safe=owned(site,value);
  if(!safe)return "";
  const url=new URL(safe);
  const mainHost=url.hostname===site || site!=="flatkey.ai" && url.hostname==="www."+site;
  return mainHost && url.protocol==="https:" && url.pathname!=="/" && !url.search && !url.hash ? safe : "";
}
// A Monday storage key often holds the Friday from the previous calendar
// week. Use the execution range and the task's Beijing due date, never its ID.
function schedule(plans:KeywordPlan[]) {
  const latest=new Map<string,KeywordPlan>();
  for(const plan of plans) {
    if(!plan?.id || !validDay(plan.weekStart))continue;
    const prior=latest.get(plan.weekStart);
    if(!prior || (plan.updatedAt||"")>(prior.updatedAt||"") ||
        plan.updatedAt===prior.updatedAt && (plan.version||0)>(prior.version||0))latest.set(plan.weekStart,plan);
  }
  const weeks=new Set<string>(), tasks=new Map<string,KeywordPlan[]>();
  for(const plan of latest.values()) {
    if(!["scheduled","reviewed"].includes(plan.status) || !Array.isArray(plan.taskIds))continue;
    const range=plan.targets?.executionRange;
    if(range || plan.targets?.cadence==="growth") {
      if(!range || !validDay(range.start) || workWeekDateRange(range.start).start!==range.start ||
         shift(range.start,6)!==range.end || ![shift(range.start,-4),shift(range.start,3)].includes(plan.weekStart))continue;
      weeks.add(range.start);
    }
    for(const id of plan.taskIds) {
      const bucket=tasks.get(id)||[];
      bucket.push(plan);tasks.set(id,bucket);
    }
  }
  return {tasks,weeks};
}
function assignment(site:LibrarySite,t:WorkflowSnapshot["tasks"][number], plans:KeywordPlan[], scheduledRefresh=false):ContentEvidence|undefined {
  const url=contentUrl(site,t.pageUrl);
  if(!t.id || !t.country || !t.language || !url || !Number.isFinite(Date.parse(t.dueAt)) ||
     (!scheduledRefresh&&!["blog","landing","cluster"].includes(t.kind)) || t.pageType==="technical" ||
     !["ready","drafting","review_pending","approved","planned","blocked","failed"].includes(t.status))return;
  if(site==="flatkey.ai" && blogPage(t) && !["US:en","US:en-US","ES:es","ES:es-ES","BR:pt","BR:pt-BR"].includes(t.country+":"+t.language))return;
  const date=seoToday(new Date(t.dueAt)),week=workWeekDateRange(date).start;
  const plan=plans.find(p=>p.targets?.executionRange
    ? p.targets.executionRange.start===week && !(site==="flatkey.ai" && t.kind==="landing" && p.targets.landing===0)
    : p.weekStart===t.weekStart && date>=p.weekStart && date<=shift(p.weekStart,6));
  if(plan)return {basis:"plan",taskId:t.id,url,date,week,planId:plan.id};
  if(t.source==="human" && (!t.capacityClass || t.capacityClass==="routine") && !t.id.startsWith("seo-hotspot:") &&
     ["ready","drafting","review_pending","approved"].includes(t.status))
    return {basis:"assignment",taskId:t.id,url,date,week};
}
function collectIdentity(site:LibrarySite, get: (country:string | null, q:string)=>Initial, source: Source, workflow?: WorkflowSnapshot) {
  const topics = new Map(source.topics?.filter(t=>t.site===site).map(t=>[t.topicId,t.name]));
  const plans=schedule(source.plans ?? (workflow?.plan?[workflow.plan]:[]));
  const excluded=new Set((workflow?.tasks||[]).filter(t=>t.siteDomain===site && (t.deletedAt||t.loopWork?.withdrawn)).map(t=>t.id));
  const knownTasks = new Set((workflow?.tasks||[]).filter(t=>t.siteDomain===site && !excluded.has(t.id)).map(t=>t.id));
  // A projection cannot supersede an original task or its withdrawal.
  const projected=(source.projection?.tasks||[]).filter(t=>!knownTasks.has(t.id)&&!excluded.has(t.id));
  const tasks=[...workflow?.tasks||[],...projected];
  const cancelled=new Set(tasks.filter(t=>t.siteDomain===site&&userCancelled(t)).map(t=>t.id));
  for (const t of source.targets) {
    if (t.site !== site || !t.keyword?.trim()) continue;
    const entry = identity(get(t.country,t.keyword));
    entry.catalog = true;
    setLanguage(entry,t.wordLanguage,"词库");
    if (t.language) entry.catalogLanguages.add(t.language);
    if (t.languageStatus === "mismatch") entry.mismatch = true;
    if (t.topicName && t.topicId) {
      entry.topicNames.set(t.topicId,t.topicName);topics.set(t.topicId,t.topicName);
    }
    if (!t.pageState || t.pageState==="published") {
      for (const item of t.publishedUrls) if (owned(site,item)) entry.delivered.add(item);
    }
    // The base workspace intersects explicit member URLs with live inventory.
    // A catalog label or an observed SERP URL does not establish this edge.
    if(t.membership==="formal" && t.keywordId && t.country && t.language && t.languageStatus==="match" &&
       t.pageState==="published" && t.sourceActive!==false && (!t.taskIds.length || t.taskIds.some(id=>!excluded.has(id)))) {
      for(const url of t.maintenancePublishedUrls||[])if(contentUrl(site,url) && t.publishedUrls.includes(url) && t.plannedUrls.includes(url))
        entry.evidence.push({basis:"inventory",taskId:"",date:source.asOf||"",url});
    }
    const cancelledPlan=t.taskIds.length>0 && t.taskIds.every(id=>cancelled.has(id));
    for (const item of t.plannedUrls) if (!cancelledPlan && owned(site,item)) {
      entry.planned.add(item);
      if(t.pageState==="planned")entry.pendingPages.add(baseUrl(item));
    }
    for (const id of t.taskIds) entry.termIds.add(id);
    if (t.country && t.rankSource === "serp" && t.rank && t.rank > 0 && t.checkedAt &&
      Number.isFinite(Date.parse(t.checkedAt)) && t.languageStatus === "match") {
      entry.ranks.push({ rank:t.rank, checkedAt:t.checkedAt, url:owned(site,t.rankUrl) });
    }
  }
  const editorialWeeks=site==="flatkey.ai"?workflow?.flatkeyWeeks:undefined;
  const effective=editorialWeeks&&executionMap(editorialWeeks);
  const settled=new Set((editorialWeeks||[]).flatMap(w=>w.slots.flatMap(s=>
    s.order?.carriedFrom?[s.order.carriedFrom+":"+s.order.id]:[])));
  const assignedMarkers=new Map<string,Marker>();
  const unready = new Set<string>();
  const byTask = new Map(tasks.map(task=>[task.id,task]));
  const inactiveIds=new Set<string>();
  const checkedAt=new Date();
  // Reuse the exact read-only CMS proof consumed by the weekly directory.
  // Older page versions and deferred orders alone never settle a new rewrite.
  const panel=source.knowledge;
  const verified=panel?.kind==="knowledge" && panel.releaseAllowed===false &&
    (panel.status==="partial" || panel.status==="complete") && blogReadbackSchema.safeParse(panel.blogReadback);
  const confirmed=new Set<string>();
  if(verified && verified.success && workflow && Date.parse(verified.data.checkedAt)<=checkedAt.getTime()){
    for(const week of editorialWeeks||[]){
      if(!week.agendaVersion || week.start>seoToday(checkedAt))continue;
      const result=weeklyAssignments({start:week.start,end:week.end},workflow,panel,checkedAt);
      for(const [id,row] of [...result.assignments,...result.deferred])if(row.done)confirmed.add(id);
    }
  }
  for(const w of editorialWeeks||[])for(const s of w.slots) {
    const o=s.order;
    if(!o||settled.has(w.start+":"+o.id)||o.taskId&&excluded.has(o.taskId)||cancelled.has(o.taskId||s.taskId||o.id))continue;
    const marker=displayOrder(o,checkedAt);
    const needsProof = !!w.agendaVersion && !editorialReady(s,o.taskId?byTask.get(o.taskId):undefined,checkedAt);
    if(o.taskId){
      assignedMarkers.set(o.taskId,marker);
      if(needsProof)unready.add(o.taskId);
    }
    if(s.gpuDeferred)plans.weeks.add(w.start);
    if(marker.expired||s.gpuDeferred)inactiveIds.add(o.taskId||o.id);
    const receipt=confirmed.has(o.id) && verified && verified.success && verified.data.rows.find(r=>
      r.orderId===o.id && r.sourceHash===o.sourceHash && r.planned===s.date && r.planned===o.date &&
      r.query===o.keyword && r.url===o.pageUrl && r.locale===s.language && r.kind===s.kind &&
      s.country===o.country && r.locale.slice(-2)===o.country && (!o.draftHash||o.draftHash===r.contentHash));
    if(receipt){
      const entry=identity(get(o.country,receipt.query));
      const taskId=o.taskId||o.id;
      inactiveIds.add(taskId);
      setLanguage(entry,o.queryLanguage,"原词证据");
      entry.delivered.add(receipt.url);
      entry.evidence.push({basis:"publication",taskId,marker,date:receipt.version,url:receipt.url,version:"sha256:"+receipt.contentHash,
        originalWeek:w.start,scheduledDate:s.date,...(s.gpuDeferred?{deferred:true}:{})});
      bind(entry,{taskId,taskLink:knownTasks.has(taskId),url:receipt.url,language:s.language,
        date:receipt.version,version:"sha256:"+receipt.contentHash,need:o.title,state:"已验收"});
      continue;
    }
    if(o.taskId&&!marker.expired&&!s.gpuDeferred||!o.keyword?.trim()||!o.pageUrl||!owned(site,o.pageUrl))continue;
    const entry=identity(get(o.country,o.keyword));
    setLanguage(entry,o.queryLanguage,"原词证据");
    const preapproved=o.state==="research" && !!w.agendaVersion && !needsProof;
    const pendingPreflight=preapproved && w.start>=JP_FROM;
    if(marker.expired||s.gpuDeferred) {
      // Only live assignments have a week key. Keep the original date and
      // order marker without treating a held draft as a historical publication.
      entry.evidence.push({basis:"history",marker,taskId:o.taskId||o.id,originalWeek:w.start,date:o.date,url:o.pageUrl,status:o.state,
        ...(s.gpuDeferred?{deferred:true}:{})});
      if(o.taskId)continue;
    } else {
      const status=o.manualRecovery?"review":needsProof||pendingPreflight?"research":preapproved?"planned":o.state;
      entry.evidence.push({basis:"assignment",marker,taskId:o.id,week:w.start,date:o.date,url:o.pageUrl,status,
        version:o.draftHash?"sha256:"+o.draftHash:undefined,rewrite:o.lane==="refresh"});
      plans.weeks.add(w.start);
      entry.planned.add(o.pageUrl);
      if(o.lane!=="refresh")entry.pendingPages.add(baseUrl(o.pageUrl));
    }
    bind(entry,{taskId:o.id,url:o.pageUrl,language:s.language,date:o.date,version:o.draftHash||"",need:o.title,
      state:s.gpuDeferred?"GPU · 暂缓":pendingPreflight?loopLabels.preapproved:o.state==="held"?"AI 已通过 · 待确认":o.state==="research"&&!preapproved?copy.research:o.state==="blocked"?copy.recheck:"已排期"});
    if(o.draftHash)entry.drafts.set(draftKey(o.id,s.language),{at:Date.parse(o.updatedAt||"")||0,reviewed:o.state==="held",url:o.pageUrl});
  }
  const existingTasks = new Set<string>();
  // Page-level growth reviews deliberately have no primary keyword. Retain
  // each explicitly market-bound source query and its original review link;
  // this is discovery/follow-up, never a keyword membership or a writer slot.
  for (const t of tasks) {
    if (t.siteDomain!==site || t.deletedAt || t.loopWork?.withdrawn || t.loopWork?.group!=="growth") continue;
    const url=owned(site,t.pageUrl);
    if (!url) continue;
    for (const s of t.loopWork.signals) {
      const match=/^(.+) · (US|ES|BR|JP)$/.exec(s.title);
      if (!match || match[2]!==t.country || match[1].trim()!==match[1]) continue;
      const entry=identity(get(match[2],match[1]));
      bind(entry,{taskId:t.id,taskLink:knownTasks.has(t.id),url,version:"",language:"",followup:true,
        state:s.kind,date:s.day,need:s.note||s.next});
    }
  }
  for (const t of tasks) {
    if (t.siteDomain !== site || !t.keyword?.trim() || t.deletedAt || t.loopWork?.withdrawn || t.channel === "github" || t.channel === "product") continue;
    const entry = identity(get(t.country,t.keyword));
    const review = editorialState(t);
    const slot=effective?.get(t.id);
    const refresh=site==="flatkey.ai" ? slot?.kind==="refresh"&&!!slot.date&&!slot.reason : t.kind==="optimization";
    let scheduled=assignment(site,t,plans.tasks.get(t.id)||[],refresh);
    if (effective && managed(t)) {
      if (slot?.date&&!slot.reason&&scheduled) {
        scheduled={...scheduled,date:slot.date,week:slot.week};
      } else if(!slot?.started||review!=="held")scheduled=undefined;
    }
    const stopped=cancelled.has(t.id);
    if(scheduled&&!stopped&&!inactiveIds.has(t.id)) {
      if(assignedMarkers.has(t.id))scheduled.marker=assignedMarkers.get(t.id);
      // Preserve the original tool reservation, but do not promote it using
      // the page locale or a different task's language for the same phrase.
      const tool=slot?.kind==="tool" && t.kind==="landing";
      const needsResearch=tool && toolNeedsResearch(t,slot);
      entry.evidence.push({...scheduled,status:needsResearch||unready.has(t.id)?"research":t.status,rewrite:refresh,
        ...(tool?{tool:true}:{}),version:t.contentVersion||undefined});
      plans.weeks.add(scheduled.week!);
    }
    if (review !== "invalid" && review !== "stale") setLanguage(entry,t.editorialReview?.queryLanguage,"原单审核");
    setLanguage(entry,(t as { wordLanguage?: string }).wordLanguage,"原单");
    if (t.topicId && topics.has(t.topicId)) entry.topicNames.set(t.topicId,topics.get(t.topicId)!);
    if (t.business && String(t.business)!=="CLUSTER") entry.businesses.add(String(t.business)==="FLATKEY_API"?"API":String(t.business)==="CLOUD_GPU"?"GPU":t.business);
    const url = owned(site,t.pageUrl);
    if (url) {
      if(!stopped&&!inactiveIds.has(t.id)) {
        entry.planned.add(url);
        if (site!=="flatkey.ai" || pendingNewPage(t) && slot?.reason!=="existing") entry.pendingPages.add(baseUrl(url));
      }
      if (t.kind==="optimization" || t.maintenance?.refresh || slot?.reason==="existing" ||
          ["published","verified","observing"].includes(t.status)) {
        existingTasks.add(t.id);
        entry.pendingPages.delete(baseUrl(url));
      }
    }
    if (t.contentVersion && !stopped) {
      entry.drafts.set(draftKey(t.id,t.language), {at:Date.parse(t.updatedAt)||0, reviewed:review==="held",url});
    }
    const state = stopped ? "用户已取消" : review === "held" ? "AI 已通过 · 待确认" : review === "revise" ? "退回修改" :
      review === "stale" || review === "invalid" ? "需复审" : t.contentVersion && !["verified","observing","published"].includes(t.status)
        ? "已有稿件 · 待核" : "原任务";
    const checked=t.researchReview;
    const reviewMatches=checked && checked.keyword===t.keyword && checked.country===t.country && checked.language===t.language;
    bind(entry,{taskId:t.id,taskLink:knownTasks.has(t.id),version:t.contentVersion||"",url,language:t.language||"",state,
      ...(stopped?{cancelled:true}:{}),
      date:Number.isFinite(Date.parse(t.dueAt))?seoToday(new Date(t.dueAt)):"",need:t.research?.intent||"",
      research:t.research ? {volume:t.research.volume,difficulty:t.research.kd,observedAt:t.research.observedAt} : undefined,
      review:reviewMatches ? {reviewedAt:checked.reviewedAt,topTen:new Set(checked.serpResults).size,
        openedFirstFive:new Set(checked.serpResults.slice(0,5).filter(u=>checked.openedResults.includes(u))).size,
        duplicateCount:checked.duplicateTaskIds.length} : undefined});
  }
  const publicationIds=new Set((workflow?.publications||[]).map(p=>p.id));
  const extraPublications=(source.projection?.publications||[]).filter(p=>!publicationIds.has(p.id));
  for (const p of [...workflow?.publications||[],...extraPublications]) {
    if (p.siteDomain !== site || !p.keyword?.trim() || !["verified","published"].includes(p.status)) continue;
    const entry = identity(get(p.country,p.keyword)), url = owned(site,p.pageUrl);
    if (url && Date.parse(p.publishedAt)<=Date.now()) entry.delivered.add(url);
    if(p.status==="verified" && p.country && p.language && p.taskId && p.contentVersion && contentUrl(site,url) &&
       Date.parse(p.publishedAt)<=Date.now() && (!p.verifiedAt || Date.parse(p.verifiedAt)<=Date.now()) &&
       ["source_blog","landing","optimization","cluster","translation","backfill_translation","prompt"].includes(p.kind))
      entry.evidence.push({basis:"publication",taskId:p.taskId,url,date:p.publishedAt,version:p.contentVersion});
    bind(entry,{taskId:p.taskId,taskLink:knownTasks.has(p.taskId),url,language:p.language||"",version:p.contentVersion,state:p.status==="verified"?"已验收":"已上线",date:p.publishedAt,need:""});
  }
  for (const archive of workflow?.historicalImports || []) {
    if (archive.siteDomain !== site) continue;
    for (const p of archive.publications) {
      if (p.verificationState === "published_unverified" || !p.keyword?.trim()) continue;
      const entry = identity(get(p.country,p.keyword)), url = owned(site,p.pageUrl);
      if (url && (p.verificationState==="live_verified" || p.verificationState==="artifact_verified") &&
          Date.parse(p.publishedAt)<=Date.now()) {
        entry.delivered.add(url);
        if(contentUrl(site,url) && p.country && p.language && p.sourceTaskId && p.contentVersion)
          entry.evidence.push({basis:"history",taskId:p.sourceTaskId,url,date:p.publishedAt,version:p.contentVersion});
      }
      bind(entry,{taskId:p.sourceTaskId,url,language:p.language,version:p.contentVersion,state:"历史交付",date:p.publishedAt,need:""});
    }
  }
  const seen=new Set<string>(), latest=new Set<string>();
  for (const d of [...source.drafts||[]].sort((a,b)=>Date.parse(b.observedAt||"")-Date.parse(a.observedAt||""))) {
    if (!d.taskId || !d.version || !d.query || !owned(site,d.url)) continue;
    const hash = JSON.stringify([d.taskId,d.version,d.language,d.country,d.query,d.url]);
    if (seen.has(hash)) continue;
    seen.add(hash);
    const entry = identity(get(d.country,d.query));
    const id=JSON.stringify([d.taskId,d.language,d.country,d.query]);
    const key=draftKey(d.taskId,d.language), current=entry.drafts.get(key), at=Date.parse(d.observedAt||"")||0;
    const previous=cancelled.has(d.taskId) || latest.has(id) || !!current && current.at>=at;
    latest.add(id);
    if (!previous) {
      if(!inactiveIds.has(d.taskId)) {
        entry.planned.add(d.url);
        if(!existingTasks.has(d.taskId))entry.pendingPages.add(baseUrl(d.url));
      }
      const reviewed=d.state==="held" && /^[a-f0-9]{64}$/.test(d.reviewDigest||"") && at>0 && at<=Date.now();
      entry.drafts.set(key,{at,reviewed,url:d.url});
    }
    setLanguage(entry,d.queryLanguage,"本地样稿");
    const state=cancelled.has(d.taskId)?"用户已取消":d.state==="held"?"本地样稿 · AI 已通过 · 待确认":d.state==="revise"?"本地样稿 · 退回修改":"本地样稿 · 待独立审核";
    bind(entry,{taskId:d.taskId,previous,...(cancelled.has(d.taskId)?{cancelled:true}:{}),url:d.url,language:d.language,version:d.version,state,date:d.observedAt||"",need:d.need});
  }
  return [...plans.weeks].sort();
}
export function primaryUrls(entry: Identity | null) {
  const bindings=Array.from(entry?.bindings.values() || [], b=>b.previous||b.cancelled||b.followup?"":b.url).filter(Boolean);
  return new Set((bindings.length ? bindings : [...(entry?.planned||[]),...(entry?.delivered||[])]).map(baseUrl));
}
// This is a read-only projection. Keep the much larger evidence archive
// untouched so that exact overview lookups still work for unassigned queries.
export function activeTerm(t:Term, week:string):Term|null {
  const src=t.source;
  if(!src?.evidence.length)return null;
  const delivered=src.evidence.filter(p=>p.basis==="publication" || p.basis==="inventory" ||
    p.basis==="history" && !p.originalWeek);
  const assignments=src.evidence.filter(p=>p.week).sort((a,b)=>a.date.localeCompare(b.date));
  const planned=assignments.filter(p=>p.week===week);
  const drafts=assignments.flatMap(p=>{
    const task=[...src.bindings.values()].find(b=>!b.previous && b.taskId===p.taskId && b.url===p.url);
    const draft=task && src.drafts.get(draftKey(task.taskId,task.language));
    return draft?.url===p.url?[{draft,assignment:p}]:[];
  });
  const approved=drafts.filter(d=>d.draft.reviewed && d.assignment.status!=="research");
  // Preserve historical delivery evidence and expose a scheduled rewrite in its own week.
  const open=planned.filter(p=>!approved.some(a=>a.assignment.taskId===p.taskId && a.assignment.url===p.url) &&
    !delivered.some(d=>d.taskId===p.taskId && d.url===p.url &&
      (!p.version || d.version?.replace(/^sha256:/,"")===p.version.replace(/^sha256:/,"")) &&
      (!(p.rewrite||p.marker) || seoToday(new Date(d.date))>=p.date)));
  const research=open.length>0&&open.every(p=>p.status==="research");
  const made=!open.length && (delivered.length>0 || approved.length>0);
  if(!made && !planned.length)return null;
  const evidence=made ? [...delivered,...approved.map(({assignment})=>({...assignment,basis:"review" as const}))] : [...delivered,...planned];
  const termIds=new Set(evidence.map(p=>p.taskId).filter(Boolean));
  const urls=new Set(evidence.map(p=>p.url));
  const bindings=new Map([...src.bindings].filter(([,b])=>b.followup || termIds.has(b.taskId) && urls.has(b.url)));
  for (const b of bindings.values()) if(b.followup) termIds.add(b.taskId);
  const source={...src,evidence,termIds,bindings,planned:new Set(planned.map(p=>p.url)),delivered:new Set(delivered.map(p=>p.url))};
  const delivery=made?(delivered.length?"published":"reviewed"):
    drafts.some(d=>d.assignment.week===week)?"draft":"none";
  const bound=primaryUrls(source);
  const record=made?evidence.find(p=>p.marker&&(p.originalWeek||p.week)===week)??evidence.find(p=>p.marker):open[0];
  const linkWeek=record?.originalWeek||record?.week;
  return {...t,source,marker:record?.marker,stage:made?"made":research?"research":"pending",delivery,recorded:true,
    planRecord:(record?.marker||record?.tool)&&linkWeek?{week:linkWeek,id:record.taskId}:undefined,
    mismatch:!!(t.stats && bound.size && t.pages.size && ![...bound].some(url=>t.pages.has(url))),
    plannedWeek:made?undefined:week,plannedDate:made?undefined:record?.date};
}
export function buildLibrary(days: KeywordDay[], source: Source, workflow?: WorkflowSnapshot, warnings: string[] = [], local = false): Library {
  const site=source.site??"flatkey.ai";
  const map = new Map<string,Initial>();
  function get(country: string | null, text: string) {
    const c = country || "?", id = key(c,text);
    let row = map.get(id);
    if (!row) { row={text,country:c,weeks:[null,null,null,null],pages:new Map(),source:null};map.set(id,row); }
    return row;
  }
  const planWeeks=collectIdentity(site,get,source,workflow);
  // Resolve exact public URLs before filtering by week. Approved drafts
  // have no publication evidence, even when a previous week is selected.
  for(const {source:src} of map.values())if(src?.pendingPages.size)
    for(const url of src.delivered)src.pendingPages.delete(baseUrl(url));
  // The byProperty/byPage keyword-day contract belongs exclusively to Flatkey.
  const propertyDays=site==="flatkey.ai" ? days : [];
  const byDay = new Map(propertyDays.map(day=>[day.date,day]));
  if (byDay.size !== propertyDays.length) throw Error("duplicate_day");
  // Cluster archives contain country/page/query observations, never a
  // byProperty total. Only one exact bound page can contribute to its trend.
  const pageDays = new Map<string, NonNullable<Source["pageDays"]>[number]>();
  for (const report of source.pageDays || []) {
    if (site === "flatkey.ai" || !report.complete || report.country===null || clusterDomainForProperty(report.property) !== site) continue;
    const id=report.date + ":" + report.country;
    if ((pageDays.get(id)?.observedAt || "") < report.observedAt) pageDays.set(id,report);
  }
  const observedDays = new Set([...byDay.keys(), ...Array.from(pageDays.values(),report=>report.date)]);
  const end = [...observedDays].sort().at(-1) || null;
  const start = end && shift(end,-27);
  const dates: string[] = [], missing: string[] = [];
  const complete = [true,true,true,true];
  let observed: string | null = null;
  function recordPage(row:Initial, url:string, metric:Measure) {
    const base=baseUrl(url);
    let pages=row.pages.get(base);
    if (!pages) { pages=new Map(); row.pages.set(base,pages); }
    const measure=sum([pages.get(url)||null,metric]);
    if (measure) pages.set(url,measure);
  }
  if (start) for (let i=0; i<28; i++) {
    const d = shift(start,i), day = byDay.get(d), w = Math.floor(i/7);
    if (!observedDays.has(d)) { missing.push(d); complete[w]=false; continue; }
    dates.push(d);
    if (!day) continue;
    if (!observed || day.observedAt>observed) observed=day.observedAt;
    for (const [region, q, clicks, impressions, position] of day.byProperty.rows) {
      const row = get(countryCode(region),q);
      row.weeks[w] = sum([row.weeks[w],{ clicks, impressions, position, days:1 }]);
    }
    for (const [region, url, q, clicks, impressions, position] of day.byPage.rows) {
      if (owned(site,url)) recordPage(get(countryCode(region),q),url,{clicks,impressions,position,days:1});
    }
  }
  const coverage = new Map<string, number[]>();
  for (const day of pageDays.values()) {
    if (!start || day.date < start) continue;
    const market=day.country??"global";
    if (!observed || day.observedAt > observed) observed=day.observedAt;
    const week=Math.floor((Date.parse(day.date)-Date.parse(start))/604800000);
    const counts=coverage.get(market) || [0,0,0,0];
    counts[week]++;
    coverage.set(market,counts);
    for (const {url,query,clicks,impressions,position} of day.rows) {
      if (!owned(site,url) || position === null || !impressions) continue;
      const row=get(market,query);
      const metric={clicks,impressions,position,days:1};
      recordPage(row,url,metric);
      const bound=primaryUrls(row.source);
      if (bound.size===1 && bound.has(url)) row.weeks[week]=sum([row.weeks[week],metric]);
    }
  }
  for (const s of source.signals || []) {
    if((s.site??"flatkey.ai")!==site)continue;
    const term = map.get(key(s.country,s.query));
    if (s.queryLanguage && term) setLanguage(identity(term),s.queryLanguage,"原词证据");
  }
  const terms = Array.from(map.values(), (row): Term => {
    const { source: src, text, country, pages } = row;
    const id = termId(site,country,text);
    const {language,conflict}=queryLanguage(src);
    const savedTopic = src?.topicNames.size === 1;
    const savedCategory = src?.businesses.size === 1;
    const labels = classify(text, savedTopic ? [...src.topicNames.values()][0] : src && src.topicNames.size>1 ? "多话题待核" : undefined,
      savedCategory ? [...src.businesses][0] : src && src.businesses.size>1 ? "分类待核" : undefined);
    const covered=site==="flatkey.ai" ? complete : complete.map((_,i)=>coverage.get(country)?.[i]===7);
    const weeks = row.weeks.map((w,i)=>covered[i]?w:null);
    const stats = covered.every(Boolean) ? sum(weeks) : null;
    const bound = primaryUrls(src);
    const mismatch = covered.every(Boolean) && Boolean(bound.size && pages.size && ![...bound].some(url=>pages.has(url)));
    const recorded=Boolean(src?.catalog || src?.bindings.size), delivery=deliveryOf(src);
    const cancelledOnly=src?.bindings.size && !src.evidence.length && !src.planned.size &&
      [...src.bindings.values()].every(binding=>binding.cancelled);
    const stage=delivery==="published" || delivery==="reviewed" ? "made" : cancelledOnly ? "cancelled" : recorded ? "pending" : "discovered";
    const expired=src?.evidence.find(p=>p.marker?.expired || p.deferred);
    const planRecord=expired?.originalWeek?{week:expired.originalWeek,id:expired.taskId}:undefined;
    return { id,text,country,...labels,language,conflict,savedTopic,savedCategory,stats,weeks,stage,delivery,marker:expired?.marker,planRecord,
      signals:trend(weeks,stats), pages, recorded, mismatch,source:src };
  });
  return { site,terms,planWeeks,end,start,dates,missing,observed,catalogAt:source.asOf,warnings,local };
}
function termId(site:LibrarySite,country:string,text:string) {
  const identityKey=site==="flatkey.ai" ? key(country,text) : JSON.stringify([site,country,text]);
  return createHash("sha256").update(identityKey).digest("hex").slice(0,32);
}
function queryLanguage(source:Identity|null) {
  const languages=[...source?.languages||[]];
  const conflict=new Set(languages.map(v=>v.split(/[-_]/)[0])).size>1 || !!source?.mismatch;
  return {conflict,language:conflict?"":languages.sort((a,b)=>b.length-a.length)[0]||""};
}

// Evidence is resolved only on an exact research deep link. It cannot alter
// the cached library, reserve capacity, assert publication or bind a new URL.
export function withExactResearch(data:Library, panel:PlatformPanel|null, query:string, market:string|null): Library {
  if(!query.trim() || query.length>500 || panel?.kind!=="competitors" || panel.releaseAllowed!==false ||
     !["complete","partial"].includes(String(panel.status)) || !Array.isArray(panel.research))return data;
  const sections=panel.research.filter(s=>s?.siteDomain===data.site);
  if(sections.length!==1 || !Array.isArray(sections[0].items))return data;
  const groups=new Map<string,CompetitorEvidence[]>();
  const number=(n:unknown,max=Infinity)=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=max?n:null;
  const date=(d:unknown)=>typeof d==="string"&&Number.isFinite(Date.parse(d))?d:null;
  const safe=(url:unknown)=>typeof url==="string"?owned(data.site,url):"";
  for(const {item,id,task} of researchEntries(sections[0],panel.sourceDay)) {
    if (item.query!==query)continue;
    const country=item.country || "?";
    if (typeof country!=="string" || !/^(?:[A-Z]{2}|\?|zzz)$/.test(country) || market&&country!==market)continue;
    const pageUrl=safe(item.pageUrl);
    if(item.pageUrl&&!pageUrl)continue;
    const group=groups.get(country)||[];
    group.push({id,taskLink:!!task,queryLanguage:typeof item.queryLanguage==="string"?item.queryLanguage:null,pageUrl,
      relatedPages:Array.isArray(item.relatedPages)?item.relatedPages.map(safe).filter(Boolean):[],
      volume:number(item.volume),difficulty:number(item.difficulty,100),metricDate:date(item.metricDate),reviewedAt:date(item.reviewedAt),
      organic:Array.isArray(item.organic10)?number(item.organic10.length,10):null,analysis:number(item.analysis5,5)});
    groups.set(country,group);
  }
  if(!groups.size)return data;
  const others=data.terms.filter(t=>t.text!==query||!groups.has(t.country));
  const found=data.terms.filter(t=>t.text===query);
  for(const [country,research] of groups) {
    const current=found.find(t=>t.country===country);
    const term:Term=current?{...current}:{
      id:termId(data.site,country,query),text:query,country,...classify(query,undefined,undefined),
      savedTopic:false,savedCategory:false,language:"",conflict:false,stats:null,weeks:[null,null,null,null],
      signals:trend([],null),pages:new Map(),recorded:false,mismatch:false,source:null,stage:"discovered",delivery:"none",
    };
    const old=term.source;
    if(old)term.source={...old,languages:new Set(old.languages),languagesFrom:new Set(old.languagesFrom)};
    const entry=identity(term);
    for(const item of research)setLanguage(entry,item.queryLanguage,"关键词调研");
    others.push({...term,...queryLanguage(entry),research});
  }
  return {...data,terms:others};
}

export const dimensionKeys = ["country","category","topic","intent"] as const;
export type Dimension = typeof dimensionKeys[number];
export function termLabel(row: Term, key: Dimension) {
  return key === "country" ? countryLabel(row.country) : row[key];
}
