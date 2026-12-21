import { z } from "zod";
import { CUTOVER, editorialSlots, type Agenda, type Order, buildWeeks, category, qualification } from "../../scripts/lib/flatkey-weekly.cjs";
import { isSeoWorkday } from "./seo-workday";
import { seoToday, shiftDay, workWeekDateRange } from "./seo-date-range";
import { WorkflowError, workflowHash } from "./seo-workflow-state";
import type {WorkflowPlan,WorkflowTask,WorkflowPublication} from "./seo-workflow";
import {editorialLabels as copy} from "./editorial-labels";

export const agendaKind="flatkey_editorial_v2";
const id=z.string().regex(/^[a-zA-Z0-9:_-][a-zA-Z0-9:_.-]{1,179}$/);
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const market=z.enum(["US","ES","BR"]);
const locale={US:"en",ES:"es",BR:"pt"};
const raw=z.string().min(1).max(240).refine(s=>s===s.trim()&&!/[\p{Cc}<>@]|https?:|(?:sk|pk)-[\w-]{12,}|(?:\d[\s.-]?){10,}|^[=+-]/iu.test(s));
const page=z.string().max(450).regex(/^https:\/\/flatkey\.ai\/[a-z0-9/-]+$/);
const schema=z.strictObject({
  id:id.refine(s=>s.startsWith("ed-")),country:market,date:z.iso.date(),index:z.int().min(0).max(6),
  lane:z.enum(["regular","extra","refresh","tool"]),title:raw,keyword:raw.optional(),pageUrl:page.optional(),
  sourceHash:hash,taskId:id.optional(),queryLanguage:z.enum(["en","es","pt","en-US","es-ES","pt-BR"]).optional(),
  type:z.enum(["comparison","alternative","best-of","tutorial","troubleshooting","review","pricing","use-case","glossary","template","tool","other"]),
  comparison:z.enum(["model","competitor","upgrade","technical"]).optional(),model:raw.optional(),
  state:z.enum(["research","assigned"])
});
const base={start:z.iso.date(),version:z.int().min(0).max(2147483646),requestId:id};
export const agendaInput=z.discriminatedUnion("action",[
  z.strictObject({...base,action:z.literal("replace"),orders:z.array(schema).max(77),
    carry:z.array(z.strictObject({id,from:z.iso.date(),version:z.int().positive(),date:z.iso.date(),index:z.int().min(0).max(4),
      sourceHash:hash,carryHash:hash,checkedAt:z.iso.datetime({offset:true}),intentStillCurrent:z.literal(true)})).max(75).optional(),planId:id,planVersion:z.int().positive()}),
  z.strictObject({...base,action:z.literal("claim"),id,runId:id,keyword:raw,queryLanguage:z.enum(["en","es","pt","en-US","es-ES","pt-BR"]),pageUrl:page,
    evidenceHash:hash,checkedAt:z.iso.datetime({offset:true}),sourceHash:hash,localIntentVerified:z.literal(true),
    uniqueIntent:z.literal(true),factsVerified:z.literal(true),targetVerified:z.literal(true)}),
  z.strictObject({...base,action:z.literal("review"),id,runId:id,draftHash:hash,evidenceHash:hash,reviewEvidenceHash:hash.optional()}),
  z.strictObject({...base,action:z.literal("hold"),id,runId:id,draftHash:hash,evidenceHash:hash,
    reviewHash:hash,reviewRun:id,score:z.int().min(90).max(100),independentAI:z.literal(true),checksPassed:z.literal(true)}),
  z.strictObject({...base,action:z.literal("block"),id,runId:id,reason:z.enum(["evidence","duplicate","billing","rejected","technical","stale","unknown"])}),
  z.strictObject({...base,action:z.literal("reconcile"),id,runId:id,reconciliationHash:hash,noActiveAttempt:z.literal(true),billingReconciled:z.literal(true)})
]);
type Graph={plans:WorkflowPlan[];tasks:WorkflowTask[];publications:WorkflowPublication[]};
export function conflict():never {throw new WorkflowError("agenda_conflict",copy.conflict,409);}
function reject():never {throw new WorkflowError("invalid_editorial_assignment",copy.invalid,422);}
function validPage(o:Order) {
  if(!o.pageUrl)return !o.taskId&&o.lane!=="refresh";
  if(o.lane==="tool")return true;
  const prefix="https://flatkey.ai"+(o.country==="US"?"":"/"+locale[o.country])+"/blog/";
  return o.pageUrl.startsWith(prefix)&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(o.pageUrl.slice(prefix.length));
}
const key=(country:string,query:string)=>country+":"+query.normalize("NFKC").toLowerCase().trim().replace(/\s+/g," ");
export function prepareAgenda(input:unknown,existing:Agenda[],graph:Graph,now=new Date()):Agenda {
  const op=agendaInput.parse(input), today=seoToday(now), old=existing.find(a=>a.start===op.start);
  if((old?.version??0)!==op.version)conflict();
  const week=workWeekDateRange(today);
  const earliest=op.action==="replace"||op.action==="claim"?week.start:shiftDay(week.start,-28);
  if(workWeekDateRange(op.start).start!==op.start||op.start<earliest||op.start>shiftDay(week.start,7))reject();
  const previous=old?.orders||[];
  const result:Agenda={start:op.start,version:op.version+1,orders:structuredClone(previous)};
  const dates=editorialSlots(op.start);
  const tasks=new Map(graph.tasks.map(t=>[t.id,t]));
  const live=new Set(graph.publications.filter(p=>p.siteDomain==="flatkey.ai"&&["published","verified"].includes(p.status)).map(p=>p.pageUrl));
  if(op.action==="replace"){
    const plan=graph.plans.find(p=>p.id===op.planId);
    if(!plan||plan.version!==op.planVersion||!("executionRange" in plan.targets)||
      plan.targets.executionRange.start!==op.start||!["reviewed","scheduled"].includes(plan.status))conflict();
    // Replacements may only change the unclaimed tail. Save a full immutable snapshot at each version.
    const locked=previous.filter(o=>o.date<today||o.carriedFrom||o.state!=="research"&&o.state!=="assigned"||
      o.taskId&&tasks.get(o.taskId)?.status!=="ready");
    if(previous.some(o=>o.taskId&&!locked.includes(o)&&!op.orders.some(n=>n.taskId===o.taskId&&n.id===o.id&&n.sourceHash===o.sourceHash)))reject();
    const carried:Order[]=[];
    for(const c of op.carry||[]){
      const source=existing.find(a=>a.start===c.from&&a.version===c.version);
      const from=source?.orders.find(o=>o.id===c.id);
      // Only unclaimed research can consume a new slot. Never copy attempts, original tasks,
      // stale trends, rejected material, or approvals into a fresh queue.
      if(c.from!==shiftDay(op.start,-7)||!from||from.date>=today||from.state!=="research"||from.taskId||
        from.sourceHash!==c.sourceHash||c.date<today||Date.parse(c.checkedAt)>now.getTime()||
        now.getTime()-Date.parse(c.checkedAt)>86400000||
        !dates.some(s=>s.date===c.date&&s.index===c.index&&s.country===from.country&&s.lane===from.lane))reject();
      carried.push({...from,date:c.date,index:c.index,originalDate:from.originalDate||from.date,
        carriedFrom:c.from,carryHash:c.carryHash});
    }
    result.orders=[...locked,...carried,...op.orders];
    for (const o of op.orders) {
      if(o.date<today||o.date<CUTOVER||!dates.some(d=>d.date===o.date))reject();
      if(o.lane==="tool"){
        if(o.index<5||o.type!=="tool"||!o.taskId)reject();
      }else if(o.type==="tool"||!dates.some(d=>d.date===o.date&&d.country===o.country&&d.lane===o.lane&&d.index===o.index))reject();
      if((o.type==="comparison")!==Boolean(o.comparison)||o.lane==="extra"&&!o.model||
        Boolean(o.taskId)!==(o.state==="assigned")||!validPage(o)||o.lane==="refresh"&&!o.keyword||
        (o.queryLanguage&&(!o.keyword||o.queryLanguage.split("-")[0]!==locale[o.country])))reject();
      if(o.taskId) {
        const t=tasks.get(o.taskId);
        const kind=o.lane==="regular"||o.lane==="extra"?"new":o.lane;
        if(!t||t.deletedAt||t.draftStartedAt||t.status!=="ready"||!plan.taskIds.includes(t.id)||category(t)!==kind||
          t.keyword!==o.keyword||t.country!==o.country||t.pageUrl!==o.pageUrl||qualification(t,live)||
          seoToday(new Date(t.dueAt))>o.date||o.lane==="extra"&&!t.capacityClass?.startsWith("authorized_")||
          o.lane==="regular"&&t.capacityClass?.startsWith("authorized_"))reject();
      }
    }
    if(result.orders.filter(o=>o.lane==="tool").length>2)reject();
  }else{
    const o=result.orders.find(row=>row.id===op.id);
    if(!o||o.taskId||o.date>today||op.action==="claim"&&o.date!==today||
      existing.some(a=>a.start>op.start&&a.orders.some(other=>other.id===o.id))||!isSeoWorkday(now)||now.getTime()<Date.parse(today+"T10:15:00+08:00"))reject();
    if(op.action==="claim"){
      if(o.state!=="research"||o.sourceHash!==op.sourceHash||o.queryLanguage&&o.queryLanguage!==op.queryLanguage||o.keyword&&o.keyword!==op.keyword||o.pageUrl&&o.pageUrl!==op.pageUrl||
        op.queryLanguage.split("-")[0]!==locale[o.country]||Date.parse(op.checkedAt)>now.getTime()||
        now.getTime()-Date.parse(op.checkedAt)>86400000||o.lane!=="refresh"&&live.has(op.pageUrl)||
        graph.tasks.some(t=>t.siteDomain==="flatkey.ai"&&!t.deletedAt&&!t.loopWork&&["ready","drafting","review_pending","approved"].includes(t.status)
          && (t.pageUrl===op.pageUrl||t.country===o.country&&t.keyword&&key(t.country,t.keyword)===key(o.country,op.keyword))
          && (t.draftStartedAt||t.status!=="ready"||seoToday(new Date(t.dueAt))<CUTOVER)))reject();
      Object.assign(o,{state:"drafting",runId:op.runId,pageUrl:op.pageUrl,keyword:op.keyword,queryLanguage:op.queryLanguage,evidenceHash:op.evidenceHash});
      if(!validPage(o))reject();
    }else if(op.action==="review"){
      if(o.state!=="drafting"||o.runId!==op.runId||o.evidenceHash!==op.evidenceHash)reject();
      // Keep claim evidence immutable. Final illustrations and reader checks may be
      // added later, so bind the independent review to the complete version as well.
      Object.assign(o,{state:"review",draftHash:op.draftHash,reviewEvidenceHash:op.reviewEvidenceHash||op.evidenceHash});
    }else if(op.action==="hold"){
      if(o.state!=="review"||o.runId!==op.runId||o.draftHash!==op.draftHash||(o.reviewEvidenceHash||o.evidenceHash)!==op.evidenceHash||
        op.reviewRun===op.runId||op.reviewHash===op.draftHash||op.reviewHash===op.evidenceHash)reject();
      Object.assign(o,{state:"held",reviewHash:op.reviewHash,reviewRun:op.reviewRun,reviewScore:op.score});
    }else if(op.action==="block"){
      if(!["research","drafting","review"].includes(o.state)||o.runId&&o.runId!==op.runId)reject();
      Object.assign(o,{state:"blocked",reason:op.reason,runId:op.runId});
    }else{
      if(o.state!=="blocked"||o.runId!==op.runId||o.reason==="rejected"||o.reason==="duplicate"||o.draftHash)reject();
      delete o.runId;delete o.reason;delete o.evidenceHash;
      o.state="research";
    }
    o.updatedAt=now.toISOString();
  }
  const unique=new Set<string>(), seen=new Set<string>();
  const active=[...existing.filter(a=>a.start!==op.start&&a.start>=shiftDay(week.start,-28)),result];
  const history=new Set(active.flatMap(a=>a.orders.flatMap(o=>o.carriedFrom?[o.carriedFrom+":"+o.id]:[])));
  for(const o of active.flatMap(a=>a.orders.filter(o=>!history.has(a.start+":"+o.id)))) {
    for(const k of ["id:"+o.id,"title:"+key(o.country,o.title),o.pageUrl&&"url:"+o.pageUrl,
      o.taskId&&"task:"+o.taskId,o.keyword&&"query:"+key(o.country,o.keyword),o.runId&&"run:"+o.runId].filter(Boolean) as string[]) {
      if(unique.has(k))reject();
      unique.add(k);
    }
    const slot=[o.date,o.country,o.index].join(":");
    if(seen.has(slot))reject();
    seen.add(slot);
  }
  const projected=buildWeeks({...graph,agendas:[result],now}).find(w=>w.start===result.start);
  if(!projected||projected.planIds.length!==1)reject();
  for(const o of result.orders){
    if(o.taskId){
      if(!projected.items.some(i=>i.taskId===o.taskId&&(i.date===o.date||i.reason==="complete")))reject();
    }else if(!projected.slots.some(s=>s.order?.id===o.id))reject();
  }
  return result;
}
export const agendaReceipt=(a:Agenda)=>({start:a.start,version:a.version,hash:workflowHash(a),count:a.orders.length,releaseAllowed:false});
