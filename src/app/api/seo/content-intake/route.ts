import { z } from "zod";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { prisma } from "@/lib/prisma";
import { authorizeWorkflow, workflowHeaders, workflowErrorResponse, readWorkflowBody } from "@/lib/seo-workflow-http";
import { WorkflowError, workflowHash } from "@/lib/seo-workflow-state";
import { workflowTaskSchema, type WorkflowTask } from "@/lib/seo-workflow";
import { intakeBuckets, beijingDay, pendingSecondaryCandidates, type ContentIntake } from "@/lib/content-work-intake";
import { contentIntakeKind, retainTaskIntake, readTaskOrigin, retainOrderIntake, contentTaskEligible } from "@/lib/services/content-work-intake";
import { librarySite } from "@/lib/keyword-library-sites";
import { canReadProjectIntake } from "@/lib/services/portfolio";
import labels from "@/lib/portfolio-labels.json";

import {agendaKind} from "@/lib/editorial-agenda";
import {workWeekDateRange} from "@/lib/seo-date-range";
import {prewritingApproved,type Agenda,type Order} from "../../../../../scripts/lib/flatkey-weekly.cjs";

export const dynamic="force-dynamic";
export const runtime="nodejs";
const site=z.string().regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*\.[a-z]{2,}$/);
const command=z.strictObject({action:z.enum(["preview","confirm"]),site,taskIds:z.array(z.string().min(1).max(180)).max(30).default([]),
  orderIds:z.array(z.string().min(1).max(180)).max(30).default([]),
  expectedDigest:z.string().regex(/^[a-f0-9]{64}$/).optional()}).refine(v=>v.taskIds.length+v.orderIds.length>0 && v.taskIds.length+v.orderIds.length<=30);
// An advance approval leaves the underlying order in research. Read the
// current agenda only for the panel, without mutating the intake or its sources.
async function scheduleDisplay(rows:ContentIntake[],now:Date) {
  const today=beijingDay(now.toISOString());
  const pending=rows.flatMap(row=>row.status==="research" && !row.claimed && row.dueDate && row.dueDate>=today &&
    row.sources.some(s=>s.ref.startsWith(row.originalId+":agenda-v"))
    ? [{row,start:workWeekDateRange(row.dueDate).start}]:[]);
  const weeks=[...new Set(pending.map(p=>p.start))];
  const display=new Set<string>();
  if(!weeks.length)return display;
  const records=await prisma.seoWorkflowRecord.findMany({
    where:{siteDomain:"flatkey.ai",kind:agendaKind,recordId:{in:weeks}},
    select:{recordId:true,version:true,siteDomain:true,payload:true}
  });
  const byId=new Map<string,{order:Order;start:string;version:number}|null>();
  for(const record of records){
    const agenda=record.payload as unknown as Agenda;
    if(record.siteDomain!=="flatkey.ai" || record.recordId!==agenda?.start ||
      record.version!==agenda.version || !Array.isArray(agenda.orders))continue;
    for(const order of agenda.orders){
      if(order?.id)byId.set(order.id,byId.has(order.id)?null:{order,start:agenda.start,version:agenda.version});
    }
  }
  for(const {row,start} of pending){
    const match=byId.get(row.originalId);
    if(!match || match.start!==start)continue;
    const o=match.order,q=o.advanceQualification;
    if(o.date!==row.dueDate || o.state!=="research" ||
      o.keyword!==row.primary || o.queryLanguage!==row.language || o.country!==row.country ||
      o.pageUrl!==row.url || !Number.isSafeInteger(match.version))continue;
    // Legacy approvals intentionally precede intake. Keep the outstanding
    // evidence visible, and require a matching source on this agenda revision.
    const version=q?.version??match.version;
    if(!Number.isSafeInteger(version) || version<1 || version>match.version ||
       row.missing.some(g=>!!q || g!=="admission-evidence-unverified") ||
       !row.sources.some(s=>s.tag===o.lane && s.ref===o.id+":agenda-v"+version+":"+o.sourceHash))continue;
    if(prewritingApproved(o,now))display.add(row.id);
  }
  return display;
}
export async function GET(request:Request) {
  try {
    const {localPreview}=await authorizeWorkflow(request);
    const params=new URL(request.url).searchParams,domain=site.parse(params.get("site"));
    if(!localPreview && !librarySite(domain) && !await canReadProjectIntake(request,domain,prisma))
      throw new WorkflowError("scope",labels.scope,403);
    const now=new Date();
    const day=params.get("day")??beijingDay(now.toISOString());z.iso.date().parse(day);
    const stored=localPreview
      ? (JSON.parse(await readFile(join(process.env.SEO_WORKFLOW_PREVIEW_DIR??join(process.cwd(),".local/seo-workflow"),"content-intake.json"),"utf8")) as ContentIntake[])
        .filter(r=>r.site===domain).map(r=>({recordId:r.id,siteDomain:r.site,payload:r,version:1}))
      : await prisma.seoWorkflowRecord.findMany({where:{kind:contentIntakeKind,siteDomain:domain},
        orderBy:[{updatedAt:"desc"},{recordId:"asc"}],take:2001,select:{recordId:true,siteDomain:true,payload:true,version:true}});
    const capped=stored.length>2000;
    const rows=stored.slice(0,2000).filter(r=>!(r.payload as ContentIntake).canonicalId).map(r=>{
      const intake=r.payload as ContentIntake;
      if(intake.id!==r.recordId || intake.site!==r.siteDomain)throw Error("content_intake_identity");
      return {...intake,version:r.version,buckets:intakeBuckets(intake,day),pendingSecondary:pendingSecondaryCandidates(intake).map(item=>item.query),
        taskHref:intake.originalTaskId?"/work/"+encodeURIComponent(intake.originalTaskId):null};
    });
    if(!localPreview && domain==="flatkey.ai" && params.get("view")==="schedule"){
      const display=await scheduleDisplay(rows,now);
      for(const row of rows)Object.assign(row.buckets,{preapproved:display.has(row.id)});
    }
    return Response.json({site:domain,day,rows,capped,local:localPreview,write:false,claimAllowed:false,releaseAllowed:false},{headers:workflowHeaders});
  }catch(error){return workflowErrorResponse(error);}
}
// Explicit metadata reconciliation, bounded to verified existing original IDs.
// It never creates or modifies a task, keyword, plan, claim or publication.
export async function POST(request:Request) {
  try {
    const {localPreview}=await authorizeWorkflow(request,true);
    if(localPreview)throw new WorkflowError("collector_required","请使用正式管理入口。",403);
    const input=command.parse(await readWorkflowBody(request));
    if(new Set(input.taskIds).size!==input.taskIds.length || new Set(input.orderIds).size!==input.orderIds.length)throw new WorkflowError("invalid_record","请核对原任务。",400);
    return Response.json(await prisma.$transaction(async tx=>{
      const records=await tx.seoWorkflowRecord.findMany({where:{kind:"task",siteDomain:input.site,recordId:{in:input.taskIds}},
        select:{recordId:true,version:true,payload:true}});
      const tasks=records.map(r=>{
        const {version,updatedAt,recordedAt,...body}=r.payload as unknown as WorkflowTask;
        const stored=z.strictObject({version:z.number().int().positive(),updatedAt:z.iso.datetime({offset:true}),recordedAt:z.iso.datetime({offset:true})}).parse({version,updatedAt,recordedAt});
        const task={...workflowTaskSchema.parse(body),...stored} as WorkflowTask;
        if(task.id!==r.recordId || task.version!==r.version || task.siteDomain!==input.site || !contentTaskEligible(task))
          throw new WorkflowError("version_conflict","请刷新后重试。",409);
        return task;
      }).sort((a,b)=>a.id.localeCompare(b.id));
      if(tasks.length!==input.taskIds.length)throw new WorkflowError("invalid_record","请核对原任务。",400);
      if(input.orderIds.length && input.site!=="flatkey.ai")throw new WorkflowError("invalid_record","请核对原任务。",400);
      const agendas=input.orderIds.length?await tx.seoWorkflowRecord.findMany({where:{kind:agendaKind,siteDomain:input.site},
        select:{recordId:true,version:true,payload:true}}):[];
      const orders=agendas.flatMap(r=>{
        const agenda=r.payload as unknown as Agenda;
        if(agenda.version!==r.version)throw new WorkflowError("version_conflict","请刷新后重试。",409);
        return agenda.orders.filter(o=>input.orderIds.includes(o.id)).map(order=>({order,agendaVersion:agenda.version}));
      }).sort((a,b)=>a.order.id.localeCompare(b.order.id));
      if(orders.length!==input.orderIds.length || new Set(orders.map(o=>o.order.id)).size!==orders.length)
        throw new WorkflowError("invalid_record","请核对原任务。",400);
      const prior=await tx.seoWorkflowRecord.findMany({where:{kind:contentIntakeKind,siteDomain:input.site},
        select:{recordId:true,version:true}});
      const origins=await Promise.all(tasks.map(t=>readTaskOrigin(tx,t)));
      const digest=workflowHash({site:input.site,tasks,origins,orders,prior:prior.sort((a,b)=>a.recordId.localeCompare(b.recordId))});
      if(input.action==="preview")return {status:"preview",digest,origins,taskIds:tasks.map(t=>t.id),orderIds:orders.map(o=>o.order.id),write:false,claimAllowed:false};
      if(input.expectedDigest!==digest)throw new WorkflowError("version_conflict","请刷新后重试。",409);
      const now=new Date();
      for(const task of tasks)await retainTaskIntake(tx,task,now);
      for(const {order,agendaVersion} of orders)await retainOrderIntake(tx,order,agendaVersion,now,false,undefined,[],true);
      return {status:"verified",digest,taskIds:tasks.map(t=>t.id),orderIds:orders.map(o=>o.order.id),write:true,claimAllowed:false,releaseAllowed:false};
    },{isolationLevel:"Serializable",timeout:30000}),{headers:workflowHeaders});
  }catch(error){return workflowErrorResponse(error);}
}
