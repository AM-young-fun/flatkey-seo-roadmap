import { editorialTopics } from "@/lib/services/editorial-topics";
import { weeklyProgressReport } from "@/lib/overview-progress";
import { seoToday, shiftDay, validRange } from "@/lib/seo-date-range";
import { loadWorkflowSnapshot } from "@/lib/services/seo-workflow";
import { loadPanel } from "@/lib/services/platform-panels";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { workflowErrorResponse, readWorkflowBody, workflowHeaders } from "@/lib/seo-workflow-http";
import { WorkflowError, workflowHash } from "@/lib/seo-workflow-state";
import { agendaKind, agendaInput, prepareAgenda, conflict, agendaReceipt } from "@/lib/editorial-agenda";
import type { WorkflowPlan, WorkflowTask, WorkflowPublication } from "@/lib/seo-workflow";
import type { Agenda } from "../../../../../../scripts/lib/flatkey-weekly.cjs";
import { authenticateImportToken } from "@/lib/services/import-tokens";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const respond=(data:unknown)=>Response.json(data,{headers:workflowHeaders});
const siteDomain="flatkey.ai";
async function auth(request:Request){
  if(process.env.NODE_ENV!=="production"||process.env.VERCEL_ENV==="preview"||!process.env.DATABASE_URL||
      !request.headers.has("authorization")||request.headers.has("origin")||!await authenticateImportToken(request))
    throw new WorkflowError("collector_required","需要采集凭据。",403);
}
export async function GET(request:Request){
  try{
    await auth(request);
    const params=new URL(request.url).searchParams;
    if(params.has("progressWeek")){
      const start=params.get("progressWeek")!;
      if(params.size!==1 || !validRange({start,end:start}) || new Date(start).getUTCDay()!==5)
        throw new WorkflowError("invalid_date","请选择有效的周五日期。",400);
      const now=new Date();
      const [snapshot,knowledge]=await Promise.all([loadWorkflowSnapshot({allHistory:true},false),
        start>seoToday(now)?null:loadPanel("knowledge",false)]);
      const range={start,end:shiftDay(start,6)};
      const weeks=snapshot.flatkeyWeeks?.filter(w=>w.start===start && w.end===range.end);
      if(weeks?.length!==1 || weeks[0].policy!=="flatkey-editorial-v2" || !weeks[0].agendaVersion ||
         weeks[0].planIds.length!==1 || weeks[0].releaseAllowed!==false)conflict();
      return respond(weeklyProgressReport(range,snapshot,knowledge,now));
    }
    const result=await prisma.$transaction(async tx=>{
      const rows=await tx.seoWorkflowRecord.findMany({where:{kind:agendaKind,siteDomain},select:{payload:true},orderBy:{weekStart:"desc"},take:8});
      const agendas=rows.map(r=>r.payload as unknown as Agenda);
      const ownedTopics=await editorialTopics(tx,agendas);
      return {storage:"database",agendas,receipts:agendas.map(agendaReceipt),ownedTopics,releaseAllowed:false};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:20000});
    return respond(result);
  }catch(err){return workflowErrorResponse(err);}
}
export async function POST(request:Request){
  try {
    await auth(request);
    const input=agendaInput.parse(await readWorkflowBody(request,128*1024));
    const requestHash=workflowHash(input),requestId=agendaKind+":"+input.requestId;
    const receipt=await prisma.$transaction(async tx=>{
      const previous=await tx.seoWorkflowEvent.findUnique({where:{requestId}});
      if(previous){
        if(previous.requestHash!==requestHash||previous.kind!==agendaKind)conflict();
        return agendaReceipt((previous.payload as unknown as {saved:Agenda}).saved);
      }
      const rows=await tx.seoWorkflowRecord.findMany({where:{OR:[{kind:"plan"},{kind:{in:[agendaKind,"task","publication"]},siteDomain}]},
        select:{kind:true,payload:true}});
      const get=<T,>(kind:string)=>rows.filter(row=>row.kind===kind).map(r=>r.payload as unknown as T);
      const agendas=get<Agenda>(agendaKind);
      if(input.action==="claim"){
        const current=agendas.find(a=>a.start===input.start);
        const order=current?.orders.find(o=>o.id===input.id);
        if(current&&order?.lane==="regular"){
          const matches=(await editorialTopics(tx,[current])).filter(row=>row.ownedTopic.originalOrderId===order.id);
          if(matches.length!==1 || matches[0].ownedTopic.sourceHash!==input.sourceHash ||
             matches[0].ownedTopic.targetUrl!==input.pageUrl || matches[0].ownedTopic.query!==input.keyword ||
             matches[0].ownedTopic.queryLanguage!==input.queryLanguage)conflict();
        }
      }
      const saved=prepareAgenda(input,agendas,{
        tasks:get<WorkflowTask>("task"),plans:get<WorkflowPlan>("plan"),publications:get<WorkflowPublication>("publication")
      });
      const key=agendaKind+":"+saved.start,version=saved.version;
      const data={version,payload:saved as unknown as Prisma.InputJsonValue};
      if(input.version===0)await tx.seoWorkflowRecord.create({data:{key,kind:agendaKind,recordId:saved.start,weekStart:saved.start,
        siteDomain,status:"internal",...data}});
      else if((await tx.seoWorkflowRecord.updateMany({where:{key,version:input.version},data})).count!==1)conflict();
      await tx.seoWorkflowEvent.create({data:{requestId,requestHash,kind:agendaKind,recordKey:key,version,
        payload:{input,saved} as unknown as Prisma.InputJsonValue}});
      return agendaReceipt(saved);
    },{isolationLevel:"Serializable",timeout:20000});
    return respond(receipt);
  }catch(err){
    if(err instanceof Prisma.PrismaClientKnownRequestError&&["P2002","P2034"].includes(err.code))
      return workflowErrorResponse(new WorkflowError("agenda_conflict","请刷新后再保存。",409));
    return workflowErrorResponse(err);
  }
}
