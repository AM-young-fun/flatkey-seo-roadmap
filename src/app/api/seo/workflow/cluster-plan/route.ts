import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { workflowErrorResponse, readWorkflowBody, workflowHeaders } from "@/lib/seo-workflow-http";
import { WorkflowError, workflowHash, workflowSnapshot, type WorkflowStoredRow } from "@/lib/seo-workflow-state";
import { agendaKind } from "@/lib/editorial-agenda";
import { clusterInput, clusterKind, conflict, prepareDisposition, receipt, type Disposition } from "@/lib/cluster-disposition";
import type { WorkflowPlan, WorkflowTask } from "@/lib/seo-workflow";
import type { Agenda } from "../../../../../../scripts/lib/flatkey-weekly.cjs";
import { authenticateImportToken } from "@/lib/services/import-tokens";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const respond=(data:unknown)=>Response.json(data,{headers:workflowHeaders});
async function auth(request:Request){
  if(process.env.NODE_ENV!=="production"||process.env.VERCEL_ENV==="preview"||!process.env.DATABASE_URL||
      !request.headers.has("authorization")||request.headers.has("origin")||!await authenticateImportToken(request))
    throw new WorkflowError("collector_required","需要采集凭据。",403);
}
export async function GET(request:Request){
  try{
    await auth(request);
    const week=z.iso.date().parse(new URL(request.url).searchParams.get("week"));
    const row=await prisma.seoWorkflowRecord.findUnique({where:{key:clusterKind+":"+week}});
    return respond(receipt(week,row?.payload as unknown as Disposition|undefined));
  } catch(e){return workflowErrorResponse(e);}
}
export async function POST(request:Request){
  try{
    await auth(request);
    const input=clusterInput.parse(await readWorkflowBody(request,128*1024));
    const {week,planId,digest}=input.proposal;
    const key=clusterKind+":"+week,requestId=clusterKind+":"+digest,requestHash=workflowHash(input);
    const result=await prisma.$transaction(async tx=>{
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('flatkey-seo-workflow-v1'))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('flatkey-seo-workflow-claims-v1'))`;
      const old=await tx.seoWorkflowRecord.findUnique({where:{key}});
      const replay=await tx.seoWorkflowEvent.findUnique({where:{requestId}});
      if(replay){
        if(replay.requestHash!==requestHash || replay.recordKey!==key || replay.version!==old?.version) conflict();
        return receipt(week,old?.payload as unknown as Disposition);
      }
      if((old?.version??0)!==input.expectedRevision) conflict();
      const now=new Date();
      const rows=await tx.seoWorkflowRecord.findMany({where:{kind:{in:["plan","task","publication",agendaKind]}},select:{kind:true,payload:true}});
      const agendas=rows.filter(r=>r.kind===agendaKind).map(r=>r.payload as unknown as Agenda);
      const records=rows.filter(r=>r.kind!==agendaKind).map(r=>({kind:r.kind,record:r.payload})) as unknown as WorkflowStoredRow[];
      const plan=records.find(r=>r.kind==="plan"&&r.record.id===planId)?.record as WorkflowPlan|undefined;
      const view=workflowSnapshot(records,{allHistory:true,agendas},"database",now).flatkeyWeeks?.find(w=>w.start===week);
      if(!plan||!view||view.planIds.length!==1||view.planIds[0]!==plan.id) return conflict();
      const tasks=records.filter(r=>r.kind==="task").map(r=>r.record as WorkflowTask);
      const leases=await tx.seoWorkflowLease.findMany({where:{status:"running",leaseUntil:{gt:now}},select:{runId:true}});
      const saved=prepareDisposition(input,plan,tasks,view.agendaVersion??0,workflowHash({plan,view}),new Set(leases.map(l=>l.runId)),now);
      const prior=old?.payload as unknown as Disposition|undefined;
      if(prior?.waitlist.some(id=>!saved.waitlist.includes(id))) conflict();
      const data={version:saved.revision,payload:saved as unknown as Prisma.InputJsonValue};
      if(!old)await tx.seoWorkflowRecord.create({data:{key,kind:clusterKind,recordId:week,weekStart:week,status:"internal",...data}});
      else if((await tx.seoWorkflowRecord.updateMany({where:{key,version:input.expectedRevision},data})).count!==1)conflict();
      await tx.seoWorkflowEvent.create({data:{requestId,requestHash,kind:clusterKind,recordKey:key,version:saved.revision,
        payload:{input,saved} as unknown as Prisma.InputJsonValue}});
      return receipt(week,saved);
    },{isolationLevel:"Serializable",timeout:20000});
    return respond(result);
  }catch(e){
    if(e instanceof Prisma.PrismaClientKnownRequestError&&["P2002","P2034"].includes(e.code))
      return workflowErrorResponse(new WorkflowError("cluster_plan_changed","请刷新后再保存。",409));
    return workflowErrorResponse(e);
  }
}
