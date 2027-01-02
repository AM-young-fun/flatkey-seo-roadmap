import type { Prisma } from "@prisma/client";
import { draftDue, ensure, hash, type Command, type Grant, type Site } from "../portfolio";
import { beijingDay, intakeBuckets, intakeId, type ContentIntake, type ContentPush } from "../content-work-intake";
import { contentIntakeKind, retainContentPush, taskIntakeStatus } from "./content-work-intake";
import { userCancelled } from "../flatkey-target";
import { claimId, clusterKind, type Disposition } from "../cluster-disposition";
import { agendaKind } from "../editorial-agenda";
import type { Agenda } from "../../../scripts/lib/flatkey-weekly.cjs";
import { dueTasks, scopesForTask } from "../../../scripts/lib/seo-task-due.cjs";
import { workflowApprovalEffectiveItemStatus, type WorkflowApproval, type WorkflowTask } from "../seo-workflow";
import { librarySite } from "../keyword-library-sites";
import { seoToday } from "../seo-date-range";

type Order = Site["orders"][number];
type PushCommand = Extract<Command,{type:"order"|"orderSource"|"stage"}>;

function orderPush(site:Site, order:Order, command:PushCommand):ContentPush {
  const {intake,stages}=order;
  const extra=command.type==="orderSource" ? command : undefined;
  const terms=extra?.secondary ?? intake?.secondary ?? [];
  const tag=extra?.tag ?? intake?.tag ?? "site:"+order.kind;
  const ref=extra?.ref ?? intake?.ref ?? order.source;
  const step=stages.at(-1)?.step;
  const status=step==="verified" ? "verified" : step==="review" ? "approved" : step==="draft" ? "drafting" : "planned";
  return {
    // These IDs are local to the project. A global /work/:taskId may identify another site.
    site:site.domain, originalId:order.id, originalTaskId:null, primary:order.keyword,
    secondary:terms.map(term=>term.keyword), country:order.market, language:intake?.queryLanguage??null,
    url:order.page, originalDate:intake?.originalDate??null, dueDate:order.day, carryReason:intake?.carryReason??null,
    source:{tag,ref,eventAt:extra?.observedAt??order.observedAt},
    status, claimed:false, firstEventAt:order.observedAt,
    missing:intake ? [] : ["original-date-unverified","query-language-unverified","secondary-unverified"]
  };
}

// The original site transaction owns both writes. No shared task, lease or schedule is created here.
export async function retainPortfolioIntake(tx:Prisma.TransactionClient,site:Site,commands:Command[],now:Date) {
  for(const command of commands) {
    if(command.type!=="order" && command.type!=="orderSource" && command.type!=="stage") continue;
    const id=command.type==="order" ? command.id : command.order;
    const order=site.orders.find(row=>row.id===id);
    ensure(order && order.site===site.id,"scope",403);
    const push=orderPush(site,order,command);
    const recordId=intakeId(site.domain,id);
    const key=contentIntakeKind+":"+recordId;
    const prior=await tx.seoWorkflowRecord.findUnique({where:{key}});
    if(prior) {
      const saved=prior.payload as unknown as ContentIntake;
      ensure(!saved.canonicalId && prior.kind===contentIntakeKind && prior.siteDomain===site.domain && prior.recordId===recordId &&
        saved.id===recordId && saved.site===site.domain && saved.originalId===id &&
        saved.originalTaskId===null && saved.url===order.page && saved.primary===order.keyword &&
        saved.country===order.market && saved.dueDate===order.day,"conflict",409);
      ensure(prior.status===saved.status && (!closed.has(saved.status) || saved.status===push.status),"conflict",409);
      const source=saved.sources.find(s=>s.tag===push.source.tag && s.ref===push.source.ref);
      if(source) ensure(source.eventAt===push.source.eventAt &&
        push.secondary.every(term=>saved.secondary.includes(term)),"conflict",409);
      push.claimed=saved.claimed && push.status!=="verified";
    } else if(command.type!=="order") {
      // Older orders predate the library. Recover the intake time from their original event.
      const events=await tx.seoWorkflowEvent.findMany({where:{recordKey:"portfolio-site-v1:"+site.id},
        select:{payload:true,requestHash:true},orderBy:{version:"asc"}});
      const original=events.find(event=>{
        const row=event.payload as unknown as {commands:Command[]};
        return row.commands.some(c=>c.type==="order" && c.site===site.id && c.id===id);
      });
      ensure(original,"readback",503);
      const row=original.payload as unknown as {commands:Command[];recordedAt:string};
      const signed=Object.fromEntries(Object.entries(order).filter(([field])=>field!=="stages"));
      ensure(hash(row.commands)===original.requestHash && row.commands.some(c=>hash(c)===hash(signed)) &&
        Date.parse(row.recordedAt)<=+now && Date.parse(row.recordedAt)>=Date.parse(order.observedAt),"readback",503);
      await retainContentPush(tx,orderPush(site,order,order),new Date(row.recordedAt));
    }
    await retainContentPush(tx,push,now);
  }
}

export type ProjectQueue="newToday"|"deferredToday"|"overdue";
const closed=new Set(["published","verified","observing","cancelled","completed"]);

type Store=Pick<Prisma.TransactionClient,"seoWorkflowRecord"> & Partial<Pick<Prisma.TransactionClient,"seoWorkflowLease">>;

// An intake is a pointer. Only the delivery worklist can identify a due
// production task. Recheck the task version and leave acquisition to its owner.
async function continuations(tasks:WorkflowTask[],now:Date) {
  const scopes=new Set(tasks.map(scopesForTask).filter(scope=>scope!==undefined));
  const candidates=new Map<string,WorkflowTask>();
  if(!scopes.size) return candidates;
  const {loadWorkflowSnapshot}=await import("./seo-workflow");
  const snapshot=await loadWorkflowSnapshot({allHistory:true,operational:true,workList:true});
  for(const scope of scopes) {
    for(const {task,disposition} of dueTasks(snapshot,scope,now).candidates) {
      if(disposition==="continue") candidates.set(task.id,task);
    }
  }
  return candidates;
}

async function currentWork(db:Store,domain:string,items:ContentIntake[],now:Date) {
  const ids=items.flatMap(row=>row.originalTaskId ? [row.originalTaskId] : []);
  const records=ids.length ? await db.seoWorkflowRecord.findMany({
    where:{kind:"task",siteDomain:domain,recordId:{in:ids}},
    select:{recordId:true,siteDomain:true,version:true,payload:true}
  }) : [];
  const tasks=new Map<string,WorkflowTask>();
  for(const record of records) {
    const task=record.payload as unknown as WorkflowTask;
    if(record.siteDomain===domain && task?.id===record.recordId && task.siteDomain===domain && task.version===record.version)
      tasks.set(task.id,task);
  }
  const flatkey=domain==="flatkey.ai";
  const [plans,agendas,reviews]=await Promise.all([
    !flatkey && tasks.size ? db.seoWorkflowRecord.findMany({where:{kind:clusterKind},select:{payload:true}}) : [],
    flatkey && items.length ? db.seoWorkflowRecord.findMany({where:{kind:agendaKind,siteDomain:domain},select:{payload:true}}) : [],
    tasks.size ? db.seoWorkflowRecord.findMany({where:{kind:"approval",siteDomain:domain},select:{payload:true}}) : []
  ]);
  const waitlist=new Set(plans.flatMap(r=>(r.payload as unknown as Disposition).waitlist));
  const orders=agendas.flatMap(r=>(r.payload as unknown as Agenda).orders);
  const reserved=new Set(orders.flatMap(order=>order.priorRefresh?[order.priorRefresh.taskId]:[]));
  const approvals=reviews.map(r=>r.payload as unknown as WorkflowApproval).filter(a=>a.siteDomain===domain);
  const claims=new Map<string,string>();
  for(const task of tasks.values()) {
    claims.set(claimId(task.id),task.id);
    claims.set(claimId(JSON.stringify([task.id,task.version])),task.id);
  }
  const leases=db.seoWorkflowLease && claims.size ? await db.seoWorkflowLease.findMany({
    where:{runId:{in:[...claims.keys()]},status:"running",leaseUntil:{gt:now}},
    select:{runId:true,stage:true}
  }) : [];
  const claimed=new Set(leases.filter(lease=>lease.stage==="TASK_"+lease.runId.slice(11).toUpperCase())
    .map(lease=>claims.get(lease.runId)));
  const day=seoToday(now);
  const ready=items.flatMap(row=>{
    const task=tasks.get(row.originalId);
    return task && row.originalTaskId===task.id && db.seoWorkflowLease && !intakeBuckets(row,day).missing &&
      !reserved.has(task.id) && !waitlist.has(task.id) && !claimed.has(task.id) &&
      (task.status==="ready" || task.status==="drafting") ? [task] : [];
  });
  return {tasks,orders:new Map(orders.map(o=>[o.id,o])),waitlist,reserved,approvals,claimed,
    due:await continuations(ready,now)};
}

function approvalVersion(task:WorkflowTask,approvals:WorkflowApproval[]) {
  if(!task.contentVersion) return null;
  for(const approval of approvals) {
    const item=approval.items.find(i=>i.taskId===task.id && i.contentVersion===task.contentVersion &&
      i.pageUrl===task.pageUrl && i.language===task.language);
    if(item && workflowApprovalEffectiveItemStatus(approval,item.id,approvals)==="approved") return item.contentVersion;
  }
  return null;
}

const priority={eligible:0,claimed:1,review:2,blocked:3,pending:4};

export async function projectQueue(db:Store,site:Site,bucket:ProjectQueue,now:Date,grant:Grant|null) {
  const day=seoToday(now);
  const records=await db.seoWorkflowRecord.findMany({
    where:{kind:contentIntakeKind,siteDomain:site.domain,status:{notIn:[...closed]}},
    select:{recordId:true,siteDomain:true,payload:true,status:true},
    orderBy:[{updatedAt:"desc"},{recordId:"asc"}]
  });
  const orders=new Map(site.orders.map(order=>[order.id,order]));
  const items=records.map(record=>{
    const row=record.payload as unknown as ContentIntake;
    ensure(record.siteDomain===site.domain && row.site===site.domain && row.status===record.status &&
      row.id===record.recordId && row.id===intakeId(site.domain,row.originalId),"readback",503);
    return row;
  }).filter(row=>!row.canonicalId && !closed.has(row.status) && intakeBuckets(row,day)[bucket]);

  const work=await currentWork(db,site.domain,site.revision?[]:items,now);
  const rows=[];
  for(const row of items) {
    if(row.url) {
      const url=new URL(row.url);
      const owned=url.hostname.replace(/^www\./,"")===site.domain ||
        site.domain==="flatkey.ai" && url.hostname.endsWith(".flatkey.ai");
      ensure(url.protocol==="https:" && owned && !url.username && !url.password && !url.port,"readback",503);
    }
    const order=orders.get(row.originalId);
    if(site.revision) {
      ensure(!row.originalTaskId && order && order.site===site.id && order.page===row.url && order.keyword===row.primary &&
        order.market===row.country && order.day===row.dueDate && order.stages.at(-1)?.step!=="verified","readback",503);
    }
    const original=row.originalTaskId ? work.tasks.get(row.originalTaskId) : undefined;
    const editorial=work.orders.get(row.originalId);
    const sameOrder=editorial && editorial.country===row.country && (editorial.keyword??null)===row.primary &&
      (editorial.pageUrl??null)===row.url && editorial.date===row.dueDate && editorial.state===row.status;
    const prior=sameOrder && original && editorial.priorRefresh?.taskId===original.id &&
      editorial.priorRefresh.taskVersion===original.version && original.pageUrl===row.url;
    const task=original?.id===row.originalId ? original : undefined;
    if(task && (task.deletedAt || task.loopWork?.withdrawn || userCancelled(task) || closed.has(taskIntakeStatus(task)))) continue;
    const bound=task && task.keyword===row.primary && task.country===row.country && task.pageUrl===row.url &&
      taskIntakeStatus(task)===row.status && beijingDay(task.dueAt)===row.dueDate;
    const taskHref=original && (bound || prior) ? "/work/"+encodeURIComponent(original.id) : null;
    const claimed=!!(bound && work.claimed.has(task.id));
    const waitlisted=work.waitlist.has(row.originalId);
    const reserved=work.reserved.has(row.originalId);
    const candidate=task && work.due.get(task.id);
    const eligible=order ? grant && draftDue(order,grant,now) :
      bound && candidate?.siteDomain===site.domain && candidate.version===task.version;
    const draft=order?.stages[0]?.version ?? (sameOrder ? editorial.draftHash : bound ? task.contentVersion : null);
    const review=order?.stages[1]?.readback ?? (sameOrder ? editorial.reviewHash : bound ? task.researchReview?.reviewedAt : null);
    const approved=order && draft && grant?.approvedVersions?.includes(hash([order.id,order.page,draft,order.destination]))
      ? draft : bound ? approvalVersion(task,work.approvals) : null;
    const gaps=[...row.missing];
    if(!row.originalDate && !gaps.includes("original-date-unverified")) gaps.push("original-date-unverified");
    if(!order && !bound && (!sameOrder || row.originalTaskId && !prior)) gaps.push("binding");
    if(row.claimed && !claimed) gaps.push("lease");
    let group:keyof typeof priority="pending";
    if(claimed) group="claimed";
    else if(waitlisted || reserved || ["blocked","failed"].includes(row.status)) group="blocked";
    else if(intakeBuckets(row,day).review || order?.stages.at(-1)?.step==="draft") group="review";
    else if(eligible && !gaps.length) group="eligible";
    const library=librarySite(site.domain);
    const termHref=library && row.primary && row.country ? "/library?"+new URLSearchParams({
      site:library,mode:"research",scope:"all",country:row.country,q:row.primary,exact:"1"
    }) : null;
    rows.push({id:row.originalId,primary:row.primary,secondary:row.secondary,country:row.country,language:row.language,
      target:row.url,originalDate:row.originalDate,dueDate:row.dueDate,reason:row.carryReason,source:row.sources,
      status:row.status,claimed,group,waitlisted,reserved,draft,review,approved,
      missing:gaps.length>0 || intakeBuckets(row,day).missing,gaps,termHref,taskHref} as const);
  }
  rows.sort((a,b)=>priority[a.group]-priority[b.group]);
  return {site:site.id,day,bucket,rows,claimAllowed:false,releaseAllowed:false};
}
