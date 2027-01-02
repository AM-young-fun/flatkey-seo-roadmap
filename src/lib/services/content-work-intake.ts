import type { Prisma } from "@prisma/client";
import {createHash} from "node:crypto";
import type { WorkflowTask } from "../seo-workflow";
import { beijingDay, intakeId, mergeContentPush, mergeIntakeAlias, currentSecondaryEvidence, type ContentIntake, type ContentPush } from "../content-work-intake";
import {userCancelled} from "../flatkey-target";
import type {Order} from "../../../scripts/lib/flatkey-weekly.cjs";

export const contentIntakeKind="content_work_intake_v1";
// Called inside the original business transaction. A failed intake write rolls
// the task write back; retry cannot leave half of the handoff committed.
export async function retainContentPush(tx: Prisma.TransactionClient, push: ContentPush, now: Date) {
  return retainContentPushes(tx,[push],now);
}
export async function retainContentPushes(tx:Prisma.TransactionClient,pushes:ContentPush[],now:Date) {
  if(!pushes.length)throw Error("content_intake_empty");
  let push=pushes[0];
  if(pushes.some(p=>p.site!==push.site || p.originalId!==push.originalId))throw Error("content_intake_site_conflict");
  let id=intakeId(push.site,push.originalId),key=contentIntakeKind+":"+id;
  let row=await tx.seoWorkflowRecord.findUnique({where:{key}});
  const redirect=(row?.payload as ContentIntake|undefined)?.canonicalId;
  if(redirect){
    id=redirect;key=contentIntakeKind+":"+id;
    row=await tx.seoWorkflowRecord.findUnique({where:{key}});
    if(!row || row.siteDomain!==push.site)throw Error("content_intake_site_conflict");
    push={...push,originalId:(row.payload as ContentIntake).originalId};
  }
  if(row && (row.siteDomain!==push.site || row.kind!==contentIntakeKind)) throw Error("content_intake_site_conflict");
  const previous=row?.payload as ContentIntake|null;
  let saved=previous;
  for(const item of pushes) saved=mergeContentPush(saved,{...item,originalId:push.originalId},now.toISOString());
  if(!saved)throw Error("content_intake_empty");
  if(previous && JSON.stringify(previous)===JSON.stringify(saved))return saved;
  const data={kind:contentIntakeKind,recordId:id,siteDomain:push.site,weekStart:row?.weekStart??beijingDay(now.toISOString()),
    status:saved.status,version:(row?.version??0)+1,payload:saved as unknown as Prisma.InputJsonValue};
  if(!row)await tx.seoWorkflowRecord.create({data:{key,...data}});
  else if((await tx.seoWorkflowRecord.updateMany({where:{key,version:row.version,siteDomain:push.site},data})).count!==1)
    throw Error("content_intake_version_conflict");
  return saved;
}

export async function retainOrderIntake(tx:Prisma.TransactionClient,order:Order,agendaVersion:number,now:Date,isNew:boolean,claimed?:boolean,secondary:string[]=[],historical=false,reviewedCarryReason?:string) {
  const site="flatkey.ai",taskId=order.priorRefresh?.taskId??order.taskId??null;
  // A reviewed later refresh is its original editorial work item, linked to
  // the existing production owner; it must not reopen the original release.
  const originalId=order.priorRefresh?order.id:taskId??order.id;
  const key=contentIntakeKind+":"+intakeId(site,originalId);
  let target=await tx.seoWorkflowRecord.findUnique({where:{key}});
  if(taskId && taskId!==order.id && !order.priorRefresh) {
    const aliasKey=contentIntakeKind+":"+intakeId(site,order.id);
    const alias=await tx.seoWorkflowRecord.findUnique({where:{key:aliasKey}});
    if(alias && !(alias.payload as ContentIntake).canonicalId) {
      const joined=mergeIntakeAlias(target?.payload as ContentIntake|null,alias.payload as ContentIntake,taskId,now.toISOString());
      const data={kind:contentIntakeKind,recordId:joined.canonical.id,siteDomain:site,weekStart:target?.weekStart??alias.weekStart,
        status:joined.canonical.status,version:(target?.version??0)+1,payload:joined.canonical as unknown as Prisma.InputJsonValue};
      if(target){if((await tx.seoWorkflowRecord.updateMany({where:{key,version:target.version,siteDomain:site},data})).count!==1)throw Error("content_intake_version_conflict");}
      else await tx.seoWorkflowRecord.create({data:{key,...data}});
      if((await tx.seoWorkflowRecord.updateMany({where:{key:aliasKey,version:alias.version,siteDomain:site},
        data:{version:alias.version+1,payload:joined.alias as unknown as Prisma.InputJsonValue}})).count!==1)throw Error("content_intake_version_conflict");
      target=await tx.seoWorkflowRecord.findUnique({where:{key}});
    }
  }
  const prior=target?.payload as ContentIntake|undefined;
  const carryReason=reviewedCarryReason??order.reason??(prior?.dueDate===order.date?prior.carryReason:null);
  const sourceRef=order.id+":agenda-v"+agendaVersion+":"+order.sourceHash;
  const originalSource=prior?.sources.find(s=>s.tag===order.lane && s.ref===sourceRef);
  const missing=[...(!order.keyword?["primary-query-unverified"]:[]),...(!order.queryLanguage?["query-language-unverified"]:[]),
    ...(!order.pageUrl?["target-unverified"]:[]),...(!order.intake?["admission-evidence-unverified"]:[]),
    ...((order.carriedFrom || prior && prior.dueDate!==order.date) && !carryReason?["carry-reason-unverified"]:[])];
  await retainContentPush(tx,{site,originalId,originalTaskId:taskId,primary:order.keyword??null,secondary,country:order.country,
    language:order.queryLanguage??null,url:order.pageUrl??null,originalDate:prior?.originalDate??order.originalDate??(!order.carriedFrom?order.date:null),
    dueDate:order.date,carryReason,...(order.carriedFrom?{carriedFrom:order.carriedFrom}:{}),
    firstEventAt:prior?.firstEventAt??(isNew?now.toISOString():null),
    status:taskId && !order.priorRefresh && prior?prior.status:order.state,
    ...(taskId && !order.priorRefresh && prior?.sourceStatus?{sourceStatus:prior.sourceStatus}:{}),
    claimed:claimed??prior?.claimed??false,missing,
    source:{tag:order.lane,ref:sourceRef,eventAt:originalSource?originalSource.eventAt:historical?null:now.toISOString(),
      eventKind:originalSource?.eventKind??(historical?"reconciliation":"business")}},now);
}

export function contentTaskEligible(task:WorkflowTask) {
  return !task.deletedAt && !task.loopWork?.withdrawn && task.channel!=="product" && task.channel!=="github" &&
    (["blog","landing","optimization","cluster","research"].includes(task.kind) || !!task.loopWork || task.kind==="technical"&&!!task.pageUrl);
}
export function taskIntakeStatus(task:Pick<WorkflowTask,"loopWork"|"status">) {
  const latestDay=task.loopWork?.signals.map(s=>s.day).sort().at(-1);
  const latest=task.loopWork?.signals.filter(s=>s.day===latestDay);
  return latest?.length && latest.every(s=>s.decision==="observe"||s.decision==="done")?"observing":task.status;
}
// Recover only the immutable first native task receipt; never infer a date
// from the current due date, article language, or the reconciliation clock.
export async function readTaskOrigin(tx:Prisma.TransactionClient,task:WorkflowTask) {
  if(!task.recordedAt || !Number.isFinite(Date.parse(task.recordedAt)))return null;
  const row=task.version===1?{payload:task}:await tx.seoWorkflowEvent.findFirst({
    where:{recordKey:"task:"+task.id,kind:"task",version:1},select:{payload:true}});
  const first=row?.payload as WorkflowTask|undefined;
  if(!first || first.id!==task.id || first.siteDomain!==task.siteDomain || first.version!==1 ||
    first.recordedAt!==task.recordedAt || !Number.isFinite(Date.parse(first.dueAt)))return null;
  return {id:task.id,site:task.siteDomain,version:1,date:beijingDay(first.dueAt),eventAt:first.recordedAt};
}
export async function retainTaskIntake(tx:Prisma.TransactionClient,task:WorkflowTask,now:Date,claimed?:boolean) {
  const key=contentIntakeKind+":"+intakeId(task.siteDomain,task.id);
  const existing=await tx.seoWorkflowRecord.findUnique({where:{key},select:{payload:true}});
  const prior=existing?.payload as ContentIntake|undefined;
  if(!contentTaskEligible(task)) {
    if(prior && (task.deletedAt||task.loopWork?.withdrawn)) await retainContentPush(tx,{...prior,
      status:"cancelled",claimed:false,source:{tag:task.source,ref:task.id+":v"+task.version,eventAt:task.updatedAt}},now);
    return;
  }
  const dueDate=beijingDay(task.dueAt);
  const origin=prior?.originalDate && prior?.firstEventAt?null:await readTaskOrigin(tx,task);
  const originalDate=prior?.originalDate??origin?.date??(task.version===1?dueDate:null);
  const carryReason=prior?.dueDate===dueDate?prior.carryReason:null;
  const missing=[...(!task.keyword?["primary-query-unverified"]:[]),...(!task.country?["market-unverified"]:[]),
    ...(!task.wordLanguage?["query-language-unverified"]:[]),...(!task.pageUrl?["target-unverified"]:[]),
    ...(!task.keywordId?["keyword-membership-unverified"]:[]),
    ...(prior && !currentSecondaryEvidence(prior,task.contentVersion)?["secondary-review-version-unverified"]:[]),
    ...((prior && prior.dueDate!==dueDate || originalDate && originalDate!==dueDate) && !carryReason?["carry-reason-unverified"]:[])];
  const disposition=userCancelled(task)?"cancelled":taskIntakeStatus(task),inactive=["observing","cancelled"].includes(disposition);
  const push:ContentPush={site:task.siteDomain,originalId:task.id,originalTaskId:task.id,
    primary:task.keyword,secondary:[],country:task.country,language:task.wordLanguage??null,url:task.pageUrl,
    originalDate,dueDate,carryReason,
    source:{tag:task.loopWork?.group??task.source,ref:task.id+":v"+task.version,eventAt:task.updatedAt},
    status:disposition,sourceStatus:task.status,claimed:inactive||["published","verified"].includes(task.status)?false:claimed??prior?.claimed??false,
    firstEventAt:prior?.firstEventAt??origin?.eventAt??(task.version===1?task.updatedAt:null),missing};
  const pushes=[push];
  if(origin)pushes.push({...push,source:{tag:"workflow-history",ref:task.id+":v1:initial-plan",eventAt:origin.eventAt,label:"Original version 1 planned date"}});
  if(task.sourceRowId) pushes.push({...push,source:{tag:task.source,
    ref:task.sourceRowId+"@task-v"+task.version,eventAt:task.updatedAt}});
  for(const evidence of task.evidence??[]) {
    const pin=createHash("sha256").update(JSON.stringify(evidence)).digest("hex").slice(0,16);
    for(const ref of new Set([evidence.artifact,evidence.url].filter((r):r is string=>!!r)))
      pushes.push({...push,source:{tag:task.capacityClass??task.source,
        ref:ref+"@"+pin+"@task-v"+task.version,eventAt:evidence.observedAt??null,label:evidence.label}});
  }
  for(const signal of task.loopWork?.signals??[]) pushes.push({...push,
    source:{tag:task.loopWork!.group+":"+signal.kind,
      ref:signal.reportId+"#"+signal.id+"@task-v"+task.version,eventAt:null,label:signal.title}});
  await retainContentPushes(tx,pushes,now);
}
