import {scheduledBlog,weeklyAssignments,type TaskChannel} from "./overview-progress";
import type {PlatformPanel} from "./platform-snapshot";
import { visibleReply, replyTitle, type ReplyDisplay } from "./backlink-receipts";
import { publisherFollowUp } from "./backlink-library";
import {displayOrder,type Marker} from "../../scripts/lib/flatkey-signals.cjs";
import {loopLabels as loopCopy} from "./loop-labels";
import {editorialLabels as copy} from "./editorial-labels";
import {pendingNewPage,userCancelled} from "./flatkey-target";
import {retiredBinding} from "../../scripts/lib/backlink-destination.cjs";
import {rank as topicRank} from "../../scripts/lib/flatkey-editorial-mix.cjs";
import {allowedToday,editorialReady,executionMap,JP_FROM,managed,type FlatkeyWeek} from "../../scripts/lib/flatkey-weekly.cjs";
import type { ReviewSnapshot } from "./flatkey-editorial";
import { channels, followUpOutcomes, isArticleQuote, legacyOutcome, stages, stoppedContact, visitLabels,
  type Backlink } from "./backlink-types";
import { currentStatus, statusLabels, type Status } from "./backlink-status";
import {backlinkFlow, currentPrice, decisionLabels, flowFailures, type FlowDisplay} from "./backlink-flow";
import type {LandingCheck} from "./backlink-scope";
import { classify, countryCode } from "./keyword-topics";
import { editorialTaskType, workTaskTypes } from "./seo-workflow-list";
import { day, firstWeek, menuWeeks, period, safeHref, searchRows, shift } from "./weekly-board";

export type BacklinkGroup = "pending" | "waiting" | "replied" | "verify" | "live" | "exception" | "rejected" | "closed";
export type BacklinkReply = "human" | "auto" | "none";
type Association = { business: string; country: string; keyword: string; targetUrl?:string; sourceUrl?:string; rankedPage?:string };
export type DirectoryRow = Association & {
  id: string; name: string; keywords: string[]; topic: string; intent: string;
  action: string; status: string; done: boolean; date: string; original: string;
  carried: boolean; href: string; source?: string; url?: string; targetHidden?: boolean; locale?: string;
  sourceEvidence?: {rankedPage?:string;period?:string;position?:number;policy?:string;origin?:string};
  historicalTarget?: boolean; plannedTarget?: boolean; cancelledTarget?:boolean; executionWeek?: string;
  queryLanguage?: string; archived?: boolean; verification?: boolean; publishedUrl?: string; associations?: Association[];
  matchedAssociation?: Association;
  taskChannel?:TaskChannel|null; marker?:Marker; editorial?:boolean; articleType?:string; model?:string;
  writing?:{kind:"new"|"refresh";today:boolean};
  preapproved?:boolean;
  gaps?:("query"|"language"|"target"|"cms"|"owned"|"proof")[];
  statusCode?: Status; statusGroup?: BacklinkGroup; statusReason?: string;
  flow?:FlowDisplay;
  qualityScore?:number;
  quoteDecision?:"decline"|"hold"|"pursue";
  reviewedPrice?:{choice:"approve"|"clarify"|"decline";quote:string;receivedAt:string};
  replyDetails?: ReplyDisplay; reply?: BacklinkReply; replyDate?: string; replySummary?: string;
  contactDate?: string; followUpDate?: string; nextDate?: string; checkDate?: string;
  lastAttempt?:string; nextCheck?:string;
  checkResult?: string; publishedDate?: string; history?: { date: string; label: string }[];
};
export type KeywordPlanRow={
  date:string;country:string;lane:"regular"|"extra"|"refresh";index:number;keyword:string;
  target?:string;topic:string;origin:string;note:string;
  reviewedDraft?:boolean;
  selection?:"bound"|"unbound";
  existingContent?:boolean;
  keywordGroup?: Extract<import("./seo-signals").Signal,{channel:"keyword-plan"}>["rows"][number]["keywordGroup"];
  stage:"proposed"|"research"|"preapproved"|"scheduled"|"drafting"|"review"|"held"|"delivered"|"vacant";
};
export type DirectoryData = {
  keywordPlan?:{week:string;asOf:string;rows:KeywordPlanRow[]};
  view: "work" | "backlinks"; rows: DirectoryRow[]; total: number; menu: string[];
  current: string; planWeek: string; warnings: string[]; today?: string;
  opportunities?:{week:string;used:number;limit:number};
  ledgerVersion?:number;
  schedule?:Pick<FlatkeyWeek,"start"|"end"|"dates"|"toolCap"|"summary"|"slots">&{
    tools:{id:string;date:string;keyword:string;research?:boolean}[];
    scheduledIds?:string[]; cancelledIds?:string[]; deliveredOrderIds?:string[];
    preapprovedIds?:string[]; todayIds?:string[]; approvalIds?:string[];
    breakdown?:ReturnType<typeof weeklyAssignments>["schedule"];
  };
};

export function verifiedKeywordPublication(p:ReviewSnapshot["publications"][number],now:number){
  return p.status==="verified" && !!p.country && !!p.language && !!p.taskId && !!p.contentVersion &&
    Date.parse(p.publishedAt)<=now && (!p.verifiedAt || Date.parse(p.verifiedAt)<=now) &&
    ["source_blog","landing","optimization","cluster","translation","backfill_translation","prompt"].includes(p.kind);
}

// A published target can satisfy a selected keyword without registering
// an order. Keep the original slot stage for operational counters.
export function matchSelectedContent(plan:DirectoryData["keywordPlan"],snapshot:ReviewSnapshot,now:Date) {
  if(!plan)return;
  const key=(country:string,keyword:string,url:string)=>JSON.stringify([country,keyword,url.replace(/\/$/,"")]);
  const selected=new Map(plan.rows.flatMap(row=>row.selection==="unbound" && row.target?
    [[key(row.country,row.keyword,row.target),row] as const]:[]));
  if(!selected.size)return;
  const match=(country:string,keyword:string,url:string,publishedAt:string)=>{
    const row=selected.get(key(country,keyword,url));
    if(!row || !(Date.parse(publishedAt)<=now.getTime()))return;
    if(row.lane!=="refresh" || day(publishedAt)>=row.date)row.existingContent=true;
  };
  for(const p of snapshot.publications){
    if(p.siteDomain==="flatkey.ai" && p.keyword && p.country && verifiedKeywordPublication(p,now.getTime()))
      match(p.country,p.keyword,p.pageUrl,p.publishedAt);
  }
  for(const archive of snapshot.historicalImports){
    if(archive.siteDomain!=="flatkey.ai")continue;
    for(const p of archive.publications)
      if(p.keyword && p.country && p.language && p.sourceTaskId && p.contentVersion &&
        (p.verificationState==="live_verified" || p.verificationState==="artifact_verified"))
        match(p.country,p.keyword,p.pageUrl,p.publishedAt);
  }
}

// Never infer an order, an approval or a published page from a keyword proposal.
// Reconcile against today's real slots each time; the live ledger wins.
export function proposedWeek(schedule:Pick<NonNullable<DirectoryData["schedule"]>,"start"|"slots"|"preapprovedIds"|"deliveredOrderIds"|"scheduledIds">|undefined,report:import("./seo-signals").Signal | undefined):DirectoryData["keywordPlan"]{
  if(!schedule||report?.channel!=="keyword-plan"||report.week!==schedule.start)return;
  const slotKey=(s:{date:string;country:string;lane?:string;index?:number})=>[s.date,s.country,s.lane,s.index].join("|");
  const candidates=new Map(report.rows.map(row=>[slotKey(row),row]));
  const termKey=(country:string,query:string)=>country+"|"+query.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu," ");
  const reserved=new Set(schedule.slots.flatMap(s=>s.order?.keyword?[termKey(s.country,s.order.keyword)]:[]));
  const heldUrls=new Set(schedule.slots.flatMap(s=>s.order?.pageUrl?[s.order.pageUrl.replace(/\/$/,"")]:[]));
  const rows:KeywordPlanRow[]=[];
  for(const slot of schedule.slots){
    const {date,country,lane,index,order}=slot;
    if(index===undefined||!lane||lane==="tool"||lane==="rapid")continue;
    const proposal=candidates.get(slotKey(slot));
    const binding=order?.keyword && proposal?.keyword===order.keyword && order.pageUrl===proposal.target;
    if(order?.keyword?.trim()){
      // A verified receipt can arrive after a held draft. Only the current
      // weekly assignment projection can establish delivery for that order.
      const stage=schedule.deliveredOrderIds?.includes(order.id)?"delivered":
        order.state==="held"?"held":order.state==="drafting"?"drafting":order.state==="review"?"review":
        schedule.preapprovedIds?.includes(order.id)?"preapproved":
        schedule.scheduledIds?.includes(order.taskId||slot.taskId||order.id)?"scheduled":"research";
      rows.push({date,country,lane,index,keyword:order.keyword,stage,target:order.pageUrl,
        ...(stage==="held" && order.draftHash?{reviewedDraft:true}:{}),
        ...(binding?{selection:"bound" as const}:{}),
        keywordGroup:binding?proposal.keywordGroup:undefined,topic:binding?proposal.topic:order.title,origin:binding?proposal.origin:"原单",
        note:stage==="delivered"?"":binding?proposal.note:order.reason??""});
    }else if(proposal&&!slot.taskId&&!order?.taskId&&!slot.gpuDeferred&&!reserved.has(termKey(country,proposal.keyword))&&
      !(proposal.target&&heldUrls.has(proposal.target.replace(/\/$/,"")))){
      // A registered position without a bound keyword may display a proposed
      // term, but that term does not inherit the order's production status.
      rows.push({...proposal,stage:order?"research":"proposed",selection:"unbound"});
    }else rows.push({date,country,lane,index,keyword:"",topic:"",origin:"",stage:"vacant",note:""});
  }
  return {week:report.week,asOf:report.observedAt,rows};
}

function publicUrl(raw?: string) {
  const link = safeHref(raw);
  if (!link) return;
  const url = new URL(link);
  return url.origin + url.pathname;
}

export function validDirectoryWeek(value: string, now = new Date()) {
  return value === "all" || value === "past" ||
    (/^\d{4}-\d\d-\d\d$/.test(value) && value >= "2000-01-01" && day(value) === value &&
      new Date(value).getUTCDay() === 5 && value <= shift(friday(day(now)), 730));
}

function friday(date: string) {
  return shift(date, -((new Date(date).getUTCDay() + 2) % 7));
}

function archiveWeek(value: string) {
  return value !== "all" && value !== "past" && value < firstWeek;
}

function menu(current: string, dates: string[], selected: string) {
  const valid = dates.filter(Boolean).sort();
  const weeks = menuWeeks(current, valid.at(-1) || "", selected);
  // Only list historical Fridays that actually have records, plus a requested empty week.
  const historical = new Set(valid.filter(d => d < firstWeek).map(friday));
  if (archiveWeek(selected)) historical.add(selected);
  return [...new Set(["past", ...[...historical].sort(), ...weeks])];
}

function scope(planWeek: string, now: Date) {
  const p = period(planWeek, now);
  // Reuse weekly completion and carry rules. Pre-cutoff weeks are immutable
  // slices of the original archive. All-time contains each original only once.
  if (planWeek === "all") return { ...p, start: "past", end: "9999-12-31" };
  if (archiveWeek(planWeek)) return { ...p, start: "past", end: shift(planWeek, 6) };
  return p;
}

const taskLabels = new Map(workTaskTypes.map(t => [t.value, t.label]));
const termKey = (country: string, query: string) => JSON.stringify([country, query]);
const businessKey = (business?: string) =>
  business === "CLOUD_GPU" ? "GPU" : business === "FLATKEY_API" ? "API" : business;

export function workDirectory(snapshot: ReviewSnapshot, topics: ReadonlyMap<string, string>,
  planWeek = "all", now = new Date(), knowledge:PlatformPanel|null=null): DirectoryData {
  const window = scope(planWeek, now);
  const eligible = snapshot.tasks.filter(t => t.siteDomain === "flatkey.ai" && !t.deletedAt &&
    !t.loopWork?.withdrawn && t.channel !== "product" && t.channel !== "github" && t.kind !== "promotion");
  const tasks = new Map(eligible.map(t => [t.id, t]));
  const cancelled=new Set(eligible.filter(userCancelled).map(t=>t.id));
  const effective=snapshot.flatkeyWeeks&&executionMap(snapshot.flatkeyWeeks);
  const selected=snapshot.flatkeyWeeks?.find(w=>w.start===(planWeek==="all"?window.current:planWeek));
  const selection=/^\d{4}-\d{2}-\d{2}$/.test(planWeek)
    ? weeklyAssignments({start:planWeek,end:shift(planWeek,6)},snapshot,knowledge,now) : null;
  const calendar=selection??(selected?weeklyAssignments({start:selected.start,end:selected.end},snapshot,knowledge,now):null);
  const weekly=selection?.assignments;
  const scheduledTasks=new Set((snapshot.flatkeyWeeks??[]).flatMap(w=>w.slots.flatMap(slot=>
    slot.taskId && scheduledBlog(slot,tasks.get(slot.taskId),now) ? [slot.taskId] : [])));
  // Match the library's country + verbatim query identity. Conflicting labels
  // stay unresolved instead of depending on whichever task was read last.
  const terms = new Map<string, { topics: Map<string, string>; businesses: Set<string> }>();
  for (const t of eligible) {
    if (!t.keyword?.trim()) continue;
    const key = termKey(t.country || "?", t.keyword);
    const term = terms.get(key) ?? { topics: new Map<string, string>(), businesses: new Set<string>() };
    if (t.topicId && topics.has(t.topicId)) term.topics.set(t.topicId, topics.get(t.topicId)!);
    const business = businessKey(t.business);
    if (business) term.businesses.add(business);
    terms.set(key, term);
  }
  const effects = new Map<string, string>();
  for (const o of snapshot.optimizations) if (o.siteDomain === "flatkey.ai") {
    for (const days of [7, 14, 28]) effects.set(o.id + "-" + days, o.taskId);
  }
  const rows: DirectoryRow[] = [];
  const researchTools=new Set<string>();
  const dates = eligible.flatMap(t => [day(t.dueAt),effective?.get(t.id)?.completed||""].filter(Boolean));
  // A withdrawn or deleted original cannot produce a new follow-up task.
  const optimizations = snapshot.optimizations.filter(o => tasks.has(o.taskId));
  for (const r of searchRows({ ...snapshot, tasks: eligible, optimizations }, window).keywords) {
    if (archiveWeek(planWeek) && r.date < planWeek) continue;
    const taskId = r.kind === "effect" ? effects.get(r.id) : r.id;
    const task = taskId ? tasks.get(taskId) : undefined;
    const managedRow=r.kind==="keyword" && task && !cancelled.has(task.id) && managed(task);
    const assigned=managedRow ? effective?.get(task.id) : undefined;
    if(managedRow && effective){
      const item=assigned;
      // Keep the original in all-time history even when it was completed
      // ahead of schedule or held back by the new language and tool rules.
      if(item?.reason==="complete"&&item.completed){
        if(planWeek!=="all" && (item.completed>window.end || planWeek!=="past"&&item.completed<planWeek))continue;
        r.date=item.completed;
        if(r.level==="done")r.carried=false;
      }else if(!item?.date){
        if(planWeek!=="all")continue;
        if(r.level!=="done"){
          r.level="archived";
          r.status=item?.reason==="superseded"?copy.cancelled:item?.started?"在制稿 · 暂缓":item?.reason==="market"?"仅保留历史":
            item?.reason==="existing"?"既有页面":item?.reason==="not_tool"?"非工具页":item?.reason==="expired"?"本周未排 · 需复核时效":"候补";
        }
      }else{
        if(planWeek!=="all"&&item.week!==planWeek)continue;
        r.date=item.date;
        r.carried=r.original!==item.date;
        if(item.kind==="tool")r.action="新工具";
      }
    }
    const keyword = (r.kind === "effect" ? r.name : r.keyword) || "";
    const country = r.country && r.country !== "待核" ? countryCode(r.country) : "?";
    const term = terms.get(termKey(country, keyword));
    const savedTopic = term?.topics.size ? term.topics.size > 1 ? "多话题待核" : [...term.topics.values()][0] :
      task?.topicId && (!keyword || keyword === task.keyword) ? topics.get(task.topicId) : undefined;
    const business = term?.businesses.size ? term.businesses.size > 1 ? "分类待核" : [...term.businesses][0] :
      businessKey(task?.business);
    const labels = classify(keyword, savedTopic, business);
    const action = r.kind !== "effect" && task && (task.loopWork || task.workClass)
      ? taskLabels.get(editorialTaskType(task)) || r.action : r.action;
    if (r.kind === "effect") dates.push(r.original);
    const toolResearch=assigned?.kind==="tool"&&r.level==="blocked"&&r.toolResearch;
    const canSchedule=!managedRow || !selected?.agendaVersion || assigned?.kind==="tool" || scheduledTasks.has(task.id);
    if(toolResearch)researchTools.add(r.id);
    rows.push({
      id: r.id, name: task?.title || r.name, keyword, keywords: keyword.trim() ? [keyword] : [],
      country, business: labels.category, topic: labels.topic, intent: labels.intent, action,
      ...(toolResearch||r.kind==="effect"||task?.kind==="review"||task?.loopWork?.group==="delivery"?{verification:true}:{}),
      ...(canSchedule&&assigned?.date&&!assigned.reason&&!toolResearch ? {executionWeek:assigned.week} : {}),
      ...(task && r.kind==="keyword" && cancelled.has(task.id) && r.level==="archived" ? {cancelledTarget:true} : {}),
      ...(canSchedule && task && r.kind==="keyword" && !cancelled.has(task.id) && pendingNewPage(task) && !assigned?.completed &&
        assigned?.reason!=="existing" && r.level!=="done" ? {plannedTarget:true} : {}),
      status: r.status, done: r.level === "done", archived: r.level === "archived",
      date: r.date, original: r.original, carried: r.carried, queryLanguage: r.queryLanguage,
      locale: r.locale, url: publicUrl(r.url),
      href: taskId ? "/work/" + encodeURIComponent(taskId) + "?planWeek=" + planWeek : "",
    });
  }
  const display=(s:string)=>Object.hasOwn(copy,s)?copy[s as keyof typeof copy]:s;
  const priority=new Map<string,number>();
  const settled=new Set((snapshot.flatkeyWeeks||[]).flatMap(w=>w.slots.flatMap(s=>
    s.order?.carriedFrom?[s.order.carriedFrom+":"+s.order.id]:[])));
  for(const w of snapshot.flatkeyWeeks||[]){
    if(planWeek!=="all"&&w.start!==planWeek)continue;
    for(const slot of w.slots){
      const o=slot.order;
      if(!o||cancelled.has(o.taskId||slot.taskId||o.id)||planWeek==="all"&&settled.has(w.start+":"+o.id))continue;
      const articleType=o.type==="other"?"其他":o.comparison==="technical"?copy.comparison:display(o.comparison||o.type);
      const marker=displayOrder(o,now);
      const action=o.lane==="refresh"?copy.rewrite:loopCopy[marker.channel];
      const taskId=o.taskId||slot.taskId;
      const ordinary=taskId&&rows.find(r=>r.id===taskId);
      const task=taskId?tasks.get(taskId):undefined;
      const scheduled=scheduledBlog(slot,task,now);
      const preapproved=w.start>=JP_FROM && o.state==="research" && editorialReady(slot,task,now);
      const awaiting=w.start>=JP_FROM && o.state==="held";
      const gaps:NonNullable<DirectoryRow["gaps"]>=[];
      if(!scheduled && !preapproved && !awaiting){
        if(!o.keyword?.trim())gaps.push("query");
        if(!o.queryLanguage||o.queryLanguage==="unknown")gaps.push("language");
        if(!o.pageUrl)gaps.push("target");
        if(o.lane==="refresh"&&(!o.intake?.originalCmsId||!o.intake.currentVersion))gaps.push("cms");
        if(o.lane==="regular"&&!o.topicBinding&&!task?.topicId)gaps.push("owned");
        if(!o.intake)gaps.push("proof");
      }
      const writing=scheduled && !marker.expired && o.state!=="held" && slot.kind!=="tool" && slot.lane!=="rapid" &&
        planWeek===w.start && w.agendaVersion && w.dates.includes(slot.date) && slot.date>=w.start && slot.date<=w.end
        ? {kind:slot.kind,today:!!task && task.status==="ready" && allowedToday(task,snapshot.flatkeyWeeks,now)} : undefined;
      const details={...(writing?{writing}:{}),...(gaps.length?{gaps}:{}),
        ...(preapproved?{preapproved:true}:{}),...(awaiting?{verification:true}:{}),
        ...(o.reason && !scheduled?{statusReason:o.reason}:{})};
      priority.set(o.taskId||o.id,slot.gpuDeferred?4:topicRank(o));
      if(ordinary){
        Object.assign(ordinary,details);
        ordinary.articleType=articleType;ordinary.action=action;ordinary.marker=marker;
        if(!scheduled){
          ordinary.plannedTarget=false;
          delete ordinary.executionWeek;
          if(!ordinary.done)ordinary.status=slot.gpuDeferred?"GPU · 暂缓":o.state==="held"?"AI 已通过 · 待确认":o.state==="research"?copy.research:copy.recheck;
        }
        continue;
      }
      const keyword=o.keyword||"";
      const labels=classify(keyword||o.title,undefined,undefined);
      const status=slot.gpuDeferred?"GPU · 暂缓":marker.expired&&o.state!=="held"?loopCopy.expired:
        preapproved?loopCopy.preapproved:
        !scheduled&&o.state==="assigned"?copy.recheck:
        {research:scheduled?"已排期":copy.research,assigned:"已排期",drafting:"制稿中",review:"待独立审核",held:"AI 已通过 · 待确认",blocked:copy.recheck}[o.state];
      rows.push({id:o.taskId||o.id,name:o.title||keyword||o.id,country:o.country,keyword,keywords:keyword?[keyword]:[],
        topic:o.model||labels.topic,business:labels.category,intent:articleType,articleType,model:o.model,action,
        status,done:false,date:o.date,original:o.originalDate||o.date,carried:!!o.carriedFrom,href:"",url:o.pageUrl,
        ...details,marker,archived:marker.expired,editorial:true,plannedTarget:scheduled&&o.lane!=="refresh",
        ...(o.state==="held"&&o.manualRecovery?{verification:true}:{}),
        executionWeek:scheduled?w.start:undefined,locale:slot.language,queryLanguage:o.queryLanguage});
      dates.push(o.date);
    }
  }
  for(const row of rows){
    const task=tasks.get(row.id);
    const originalId=row.marker?.orderId??row.id;
    const assignment=weekly?.get(originalId);
    if(selection?.deferred.get(originalId)?.done){
      row.status="已上线";
      row.done=true;
      row.archived=false;
      row.plannedTarget=false;
      row.taskChannel=null;
      delete row.writing;
      continue;
    }
    if(assignment){
      row.taskChannel=assignment.channel;
      if(assignment.done)researchTools.delete(row.id);
      if(assignment.done && !row.done){
        delete row.preapproved;
        if(row.editorial)delete row.verification;
        row.status=assignment.channel==="models"?"已验收":"已上线";
        row.done=true;
        row.archived=false;
        row.plannedTarget=false;
      }
    }else if(weekly && selected?.agendaVersion)row.taskChannel=null;
    else if(!weekly && task && !cancelled.has(task.id)){
      if(task.kind==="review" && task.loopWork?.group==="models")row.taskChannel="models";
      if(effective?.get(task.id)?.kind==="tool" && task.kind==="landing")row.taskChannel="tool";
    }
    if(row.done||row.archived||row.verification||row.taskChannel==="tool"||row.taskChannel==="models")delete row.writing;
  }
  rows.sort((a,b)=>Number(!!b.editorial)-Number(!!a.editorial)|| (a.editorial?a.date.localeCompare(b.date)||(priority.get(a.id)??2)-(priority.get(b.id)??2)||a.country.localeCompare(b.country):0));
  const schedule=selected&&{start:selected.start,end:selected.end,dates:selected.dates,slots:selected.slots,
    ...(calendar?.schedule ? {
      breakdown:calendar.schedule, preapprovedIds:calendar.preapprovedIds,
      todayIds:calendar.todayIds, approvalIds:calendar.approvalIds,
      deliveredOrderIds:selected.slots.flatMap(({order})=>order && calendar.assignments.get(order.id)?.done?[order.id]:[]),
    } : {}),
    scheduledIds: selected.agendaVersion ? selected.slots.flatMap(slot => {
      const id=slot.order?.taskId||slot.taskId||slot.order?.id;
      if(!id || cancelled.has(id) || slot.gpuDeferred || !slot.order) return [];
      const assignment=weekly?.get(slot.order.id);
      return assignment || scheduledBlog(slot,tasks.get(id),now) ? [id] : [];
    }) : undefined,
    cancelledIds:selected.slots.flatMap(slot=>{
      const id=slot.order?.taskId||slot.taskId||slot.order?.id;
      return id&&cancelled.has(id)?[id]:[];
    }),
    toolCap:selected.toolCap,summary:selected.agendaVersion ? {...selected.summary,
      readyNew:selected.slots.filter(s=>s.kind==="new"&&s.lane!=="rapid"&&
        scheduledBlog(s,s.taskId?tasks.get(s.taskId):undefined,now)).length,
      readyRefresh:selected.slots.filter(s=>s.kind==="refresh"&&
        scheduledBlog(s,s.taskId?tasks.get(s.taskId):undefined,now)).length,
    } : selected.summary,
    tools:selected.items.flatMap(item=>item.kind==="tool" && item.date && tasks.has(item.taskId) && !cancelled.has(item.taskId)
      ? [{id:item.taskId,date:item.date,keyword:tasks.get(item.taskId)!.keyword||tasks.get(item.taskId)!.title,
          ...(researchTools.has(item.taskId)?{research:true}:{})}]:[])
      .sort((a,b)=>a.date.localeCompare(b.date))};
  return { view: "work", today:day(now), ...(schedule?{schedule}:{}), rows, total: rows.length, menu: menu(window.current, dates, planWeek),
    current: window.current, planWeek, warnings: [] };
}

function linkAssociation(t: Backlink, keyword: string): Association {
  const business = t.category === "gpu" ? "GPU" :
    t.category === "gateway" || t.category === "token" ? "API" :
    /\/(?:compute|gpus?)(?:\/|$)/i.test(publicUrl(t.targetUrl) || "") ? "GPU" :
    classify(keyword, undefined, undefined).category;
  return { country: t.market || "?", business, keyword };
}

const backlinkGroups: Record<Status, BacklinkGroup> = {
  materials: "pending", candidate: "pending", pending: "pending", approved: "pending",
  contacted: "waiting", auto: "waiting", submitted: "waiting", replied: "replied",
  found: "verify", live: "live", rejected: "rejected", closed: "closed",
  bounced: "exception", uncertain: "exception", limited: "exception", unconfirmed: "exception",
};
type LinkEvent = Backlink["history"][number];
const contacts = new Set([stages.contacted, "已发出", "已投稿", "已提交", "发送成功"]);
const cycleStarts = new Set([stages.candidate, stages.pending, stages.approved, "免费候选待审核"]);
const checkLabels = new Set(Object.values(visitLabels).map(label => "回访 · " + label));
const historyLabels = new Set([
  ...Object.values(decisionLabels), "核验恢复", "已核验上线", "复查通过","联系结果待核","回复结果待核","询价已发出","已跟进回复","核实渠道","核实投递","收件箱已核对",
  ...Object.values(stages), ...Object.values(followUpOutcomes), ...contacts, ...cycleStarts, ...checkLabels,
  "新增来源", "导入候选", "更新资料", "报价待审", "人工验收上线", "复查", "跟进",
  "退订", "拒收", "地址无效", "拒绝联系", "投递结果未知", "发送结果未知",
]);
const outcomeOf = (e: LinkEvent) => e.label === "跟进" ? e.outcome ?? legacyOutcome(e.note || "") : undefined;

function contactDay(event: LinkEvent) {
  // The advance operation records the actual send day ahead of the private note.
  const logged = day(event.at);
  const stamp = /^(\d{4}-\d\d-\d\d) · /.exec(event.note || "")?.[1];
  return stamp && day(stamp) && stamp <= logged ? stamp : logged;
}

function linkEvidence(t: Backlink) {
  const { key: statusCode, reason } = currentStatus(t);
  const statusGroup = backlinkGroups[statusCode];
  const lastCheck = t.watch?.checks.at(-1);
  const history: { date: string; label: string }[] = [];
  // Only known ledger labels may leave the server. In particular, a label can
  // itself be untrusted in historical imports, even when its note is omitted.
  for (const event of t.history) {
    const outcome = outcomeOf(event);
    const label = outcome && Object.hasOwn(followUpOutcomes, outcome) ? followUpOutcomes[outcome] : event.label;
    const date = day(event.at);
    if (date && event.failure && Object.hasOwn(flowFailures,event.failure)){
      const [step,reason]=flowFailures[event.failure];
      history.push({date,label:step+" · "+reason});
    }else if (date && historyLabels.has(label)) history.push({ date, label });
    if (history.length === 8) break;
  }
  // Newest first, including ties. A reopened record starts a new cycle. Older
  // replies remain historical and cannot be attributed to a new contact.
  let reply: BacklinkReply = "none", replyDate = "", replySummary: string | undefined;
  let contactDate = "", followUpDate = "", reset = false;
  for (const event of t.history) {
    if (cycleStarts.has(event.label)) { reset = true; break; }
    if (contacts.has(event.label)) { contactDate = contactDay(event); break; }
    if (!followUpDate && (event.label === "跟进" || event.label === "复查" || checkLabels.has(event.label)))
      followUpDate = day(event.at);
    if (reply !== "none") continue;
    if (event.label === stages.replied) {
      reply = "human";
      replyDate = day(event.at);
      if (/^mail-\d+\/reply-\d+\s*·\s*编辑报价$/.test((event.note || "").trim())) replySummary = "编辑报价";
    } else if (event.label === followUpOutcomes.auto || outcomeOf(event) === "auto") {
      reply = "auto";
      replyDate = day(event.at);
    }
  }
  // A manually recorded response can coexist with a subsequent visit result.
  if (t.stage === "replied" && reply === "none") reply = "human";
  if (reply === "human" && t.expenses?.some(quote => isArticleQuote(t, quote))) replySummary = "编辑报价";
  const replyDetails=visibleReply(t);
  if (replyDetails && replyDetails.kind===reply){
    replySummary=replyTitle(replyDetails);
    replyDate=day(replyDetails.receivedAt);
  }
  if (!reset) contactDate = day(t.watch?.submittedAt) || contactDate;
  const checkDate = !reset && lastCheck ? day(lastCheck.date) : "";
  const checkResult = checkDate && lastCheck ? visitLabels[lastCheck.result] : undefined;
  if (checkDate > followUpDate) followUpDate = checkDate;
  // Old nextDate values can remain after a bounce or an unconfirmed attempt.
  const stopped = ["closed", "exception", "rejected", "verify"].includes(statusGroup) ||
    stoppedContact(t.history, t.watch);
  const publishedDate = ["live", "closed"].includes(statusCode) ? day(t.publication?.date) : "";
  return {
    statusCode, statusGroup, status: statusLabels[statusCode],
    statusReason: statusCode === "found" || statusCode === "rejected" ? undefined : reason,
    reply, ...(replyDetails?{replyDetails}:{}), replyDate: replyDate || undefined, replySummary, contactDate: contactDate || undefined,
    followUpDate: followUpDate || undefined, nextDate: stopped ? undefined : day(t.nextDate) || undefined,
    checkDate: checkDate || undefined, checkResult, publishedDate: publishedDate || undefined,
    publishedUrl: publishedDate ? publicUrl(t.publication?.url) : undefined, history,
  };
}

type DirectoryQuote = { id:string; quoteProof:string; sourceUrl:string; target:string; decision:DirectoryRow["quoteDecision"] };
export function backlinkDirectory(items: Backlink[], planWeek = "all", now = new Date(),
  checks?:Record<string,LandingCheck>, quotes:readonly DirectoryQuote[]=[]): DirectoryData {
  const window = scope(planWeek, now);
  const dates: string[] = [], rows: DirectoryRow[] = [];
  const seen = new Set<string>();
  for (const t of items) {
    // An ID represents one ledger record. Do not collapse separate markets or
    // distinct placements just because they cite the same publisher.
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    const flow=backlinkFlow(t,checks?.[t.targetUrl],now);
    const offer=currentPrice(t,now);
    const price=flow.bucket==="quote"?offer:undefined;
    const quality=t.history.find(h=>h.quality?.sourceUrl===t.sourceUrl&&h.quality.target===t.targetUrl)?.quality;
    const quote=price&&quotes.find(q=>q.id===t.id&&q.quoteProof===price.proof&&
      q.sourceUrl===t.sourceUrl&&q.target===t.targetUrl);
    const evidence = {...linkEvidence(t),...(price?{reply:"human" as const,replyDetails:price.display,
      replySummary:replyTitle(price.display),replyDate:day(price.receivedAt)}:{})};
    if(flow.failure||flow.bucket==="quote")evidence.nextDate=undefined;
    const events = t.history.map(e => day(e.at));
    const original = [...events, evidence.contactDate, evidence.publishedDate].filter(Boolean).sort()[0] || day(t.nextDate);
    const due=evidence.nextDate;
    const retired=retiredBinding(t.market || "?",t.keyword || "",t.targetUrl);
    const open=!retired&&!flow.failure&&!stoppedContact(t.history,t.watch)&&["pending","waiting","verify","replied"].includes(evidence.statusGroup);
    const follow=!!due&&open&&due>=planWeek&&due<=window.end;
    const carry=!!original&&open&&original<window.current&&planWeek===window.current&&(!due||due<window.current);
    const touched=[...events,evidence.publishedDate,evidence.checkDate,evidence.replyDate].some(d=>d&&d>=planWeek&&d<=window.end);
    dates.push(...events,original,...(evidence.replyDate?[evidence.replyDate]:[]),...(due&&open?[due]:[]));
    if(planWeek==="past"&&(!original||original>window.end))continue;
    if(planWeek!=="all"&&planWeek!=="past"&&!follow&&!carry&&!touched&&(!original||original<planWeek||original>window.end))continue;
    const originalKeywords = [...new Set([t.keyword, ...(t.relatedKeywords || [])].filter(k => k?.trim()))];
    const associations = (originalKeywords.length ? originalKeywords : [""]).map(k => linkAssociation(t, k));
    for(const b of t.discoveryBindings??[]){
      if(b.market===t.market&&b.targetUrl===t.targetUrl&&b.keyword===t.keyword&&
        b.sourceUrl===t.sourceUrl&&b.rankedPage===(t.competitor?.url??t.rivalUrl))continue;
      const association = linkAssociation({...t,market:b.market,targetUrl:b.targetUrl,category:"other"},b.keyword);
      associations.push({...association,
        targetUrl:publicUrl(b.targetUrl),sourceUrl:publicUrl(b.sourceUrl),rankedPage:publicUrl(b.rankedPage)});
    }
    const keywords = [...new Set(associations.map(a=>a.keyword).filter(Boolean))];
    const primary = associations[0];
    const labels = classify(primary.keyword, undefined, primary.business);
    const done = flow.bucket === "live";
    rows.push({
      id: t.id, name: t.name, ...primary, keywords, associations, topic: labels.topic,
      intent: labels.intent, action: channels[t.channel], ...evidence, ...publisherFollowUp(t,flow,now), flow, done,
      ...(quality?{qualityScore:quality.score}:{}),
      ...(quote?{quoteDecision:quote.decision}:{}),
      ...(offer?.choice?{reviewedPrice:{choice:offer.choice,quote:offer.quote,receivedAt:offer.receivedAt}}:{}),
      archived: ["closed", "rejected", "bounced"].includes(evidence.statusCode),
      date: (done && evidence.publishedDate) || (follow && due) || (carry && window.current) || original, original, carried: carry||!!(follow&&original&&original<planWeek),
      source: publicUrl(t.sourceUrl), url: publicUrl(t.targetUrl),
      sourceEvidence: {
        rankedPage:publicUrl(t.competitor?.url??t.rivalUrl), period:t.competitor?.period,position:t.competitor?.position,
        policy:publicUrl(t.discovery?.policyUrl??t.profile?.evidenceUrl),origin:t.profile?.screening?.origin,
      },
      ...(retiredBinding(primary.country,primary.keyword,t.targetUrl)?{historicalTarget:true}:{}),
      // A redacted query may represent a different page. Keep it out of exact matches.
      ...(t.targetUrl?.includes("?") ? {targetHidden:true} : {}),
      href: "/backlinks?view=all&taskId=" + encodeURIComponent(t.id),
    });
  }
  return { view: "backlinks", rows, total: rows.length, menu: menu(window.current, dates, planWeek),
    current: window.current, planWeek, warnings: [] };
}
