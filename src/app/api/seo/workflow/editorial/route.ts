import { editorialTopics, editorialTopicLookup } from "@/lib/services/editorial-topics";
import { readSignal } from "@/lib/services/seo-signals";
import { weeklyProgressReport } from "@/lib/overview-progress";
import { seoToday, shiftDay, validRange } from "@/lib/seo-date-range";
import { loadWorkflowSnapshot } from "@/lib/services/seo-workflow";
import { loadPanel } from "@/lib/services/platform-panels";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { workflowErrorResponse, readWorkflowBody, workflowHeaders } from "@/lib/seo-workflow-http";
import { WorkflowError, workflowHash } from "@/lib/seo-workflow-state";
import { agendaKind, agendaInput, prepareAgenda, conflict, agendaReceipt, confirmedRefreshAdmission, confirmedAdvanceAdmission } from "@/lib/editorial-agenda";
import type { WorkflowPlan, WorkflowTask, WorkflowPublication, WorkflowOptimization, WorkflowApproval, WorkflowRun } from "@/lib/seo-workflow";
import { hotspotLeaseConflict } from "@/lib/growth-hotspot-admission";
import { JP_FROM, type Agenda } from "../../../../../../scripts/lib/flatkey-weekly.cjs";
import { authenticateImportToken } from "@/lib/services/import-tokens";
import { authorizedBrRecovery, brRecoveryDigest, legacyWriterTask, verifiedBrHistory } from "@/lib/br-writer-recovery";
import { displayPanels } from "@/lib/services/platform-store";
import {retainOrderIntake} from "@/lib/services/content-work-intake";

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
    if(params.has("topicQuery")){
      const queries=params.getAll("topicQuery");
      if(params.size!==queries.length||queries.length>3||new Set(queries).size!==queries.length||
        queries.some(q=>!q.trim()||q.trim()!==q||q.length>500||Array.from(q).some(c=>c.charCodeAt(0)<32)))
        throw new WorkflowError("invalid_topic_query","请提供一至三个原始查询词。",400);
      return respond(await prisma.$transaction(tx=>editorialTopicLookup(tx,queries),
        {isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:20000}));
    }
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
    const params=new URL(request.url).searchParams;
    const preview=params.size===1&&params.get("preview")==="1"&&
      (input.action==="admitOriginal"||input.action==="replan"||input.action==="bind"||input.action==="reserveJapanese"||input.action==="approveJapanese"||input.action==="approveFlex"||input.action==="approveGlossary"||
        input.action==="recoverBrWriter"||input.action==="recoverReviewedRefresh"||input.action==="replace"&&input.orders.length===0&&!!input.carry?.length||
        input.start>=JP_FROM&&(input.action==="rapid"||input.action==="replace"));
    if(params.size&&!preview)conflict();
    if(input.action==="recoverBrWriter" && !authorizedBrRecovery(input,preview))conflict();
    if(input.action==="admitOriginal" && preview===!!input.expectedDigest)conflict();
    const requestHash=workflowHash(input),requestId=agendaKind+":"+input.requestId;
    const receipt=await prisma.$transaction(async tx=>{
      const mayLink = input.action === "recoverBrWriter" || input.action === "admitOriginal" || input.action === "replan" || input.action === "claim" || input.action === "approveFlex" || input.action === "approveGlossary" && input.priorRefresh ||
        input.action === "recoverReviewedRefresh" && input.rows.some(row => row.priorRefresh);
      if (mayLink) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('flatkey-seo-workflow-claims-v1'))`;
      const previous=await tx.seoWorkflowEvent.findUnique({where:{requestId}});
      if(previous){
        if(input.action==="recoverBrWriter"||preview||previous.requestHash!==requestHash||previous.kind!==agendaKind)conflict();
        return agendaReceipt((previous.payload as unknown as {saved:Agenda}).saved);
      }
      const rows=await tx.seoWorkflowRecord.findMany({where:{OR:[{kind:"plan"},{kind:{in:[agendaKind,"task","publication"]},siteDomain}]},
        select:{kind:true,payload:true}});
      const get=<T,>(kind:string)=>rows.filter(row=>row.kind===kind).map(r=>r.payload as unknown as T);
      const agendas=get<Agenda>(agendaKind);
      const tasks=get<WorkflowTask>("task");
      let retainedPricing:Map<string,{sourceHash:string;carryHash:string;draftHash:string;reviewHash:string}>|undefined;
      if(input.action==="admitOriginal" && input.retainedOrder?.pricingOriginal){
        const history=await tx.seoWorkflowEvent.findMany({where:{kind:agendaKind,
          recordKey:agendaKind+":"+input.start,version:{lte:input.version},
          payload:{path:["input","action"],equals:"replace"}},
          select:{version:true,requestHash:true,payload:true},orderBy:{version:"desc"},take:64});
        retainedPricing=new Map();
        for(const event of history){
          const record=event.payload as unknown as {input:unknown;saved:Agenda};
          const parsed=agendaInput.safeParse(record.input);
          if(!parsed.success || parsed.data.action!=="replace" || workflowHash(parsed.data)!==event.requestHash ||
             record.saved?.version!==event.version)continue;
          for(const transfer of parsed.data.carry??[]){
            if(transfer.id!==input.retainedOrder.id || !transfer.pricingReview)continue;
            const order=record.saved.orders.find(o=>o.id===transfer.id);
            if(!order || order.carryHash!==transfer.carryHash || order.sourceHash!==transfer.sourceHash ||
               order.sourceHash!==transfer.pricingReview.sourceHash)conflict();
            if(retainedPricing.has(order.id))conflict();
            retainedPricing.set(order.id,{sourceHash:order.sourceHash,carryHash:order.carryHash,
              draftHash:transfer.pricingReview.draftHash,reviewHash:transfer.pricingReview.reviewHash});
          }
        }
      }
      let refreshAdmission,advanceAdmission;
      const claiming=input.action==="claim"?agendas.find(a=>a.start===input.start)?.orders.find(o=>o.id===input.id):undefined;
      if(input.action==="claim" && (claiming?.advanceQualification || input.catchUpDay&&claiming?.lane==="refresh")){
        const history=await tx.seoWorkflowEvent.findMany({
          where:{kind:agendaKind,recordKey:agendaKind+":"+input.start,version:{lte:input.version},
            AND:[{payload:{path:["input","action"],equals:"admitOriginal"}},
              {payload:{path:["input","order","id"],equals:input.id}}]},
          select:{version:true,requestHash:true,payload:true},take:2,
        });
        if(claiming?.advanceQualification)advanceAdmission=confirmedAdvanceAdmission(history,input.start,input.id);
        else refreshAdmission=confirmedRefreshAdmission(history,input.start,input.id);
      }
      const pins = input.action === "recoverReviewedRefresh" ? input.rows.map(row => row.priorRefresh)
        : input.action === "approveGlossary" ? [input.priorRefresh]
        : input.action === "claim" ? [agendas.find(a => a.start === input.start)?.orders.find(o => o.id === input.id)?.priorRefresh] : [];
      const ids = pins.flatMap(pin => pin ? [pin.taskId] : []);
      let ownerChecks;
      if (ids.length) {
        const [clock] = await tx.$queryRaw<{now: Date}[]>`SELECT CURRENT_TIMESTAMP AS now`;
        const leases = await tx.seoWorkflowLease.findMany({
          where:{status:"running",leaseUntil:{gt:clock.now}},
          select:{runId:true,status:true,stage:true,scheduledFor:true,leaseUntil:true},
        });
        const records = await tx.seoWorkflowRecord.findMany({
          where:{OR:[
            {kind:"approval",siteDomain},
            {kind:"optimization",siteDomain,OR:ids.map(taskId => ({payload:{path:["taskId"],equals:taskId}}))},
            {kind:"run",OR:[{status:"running"},{recordId:{in:leases.map(l=>l.runId)}}]},
          ]},select:{kind:true,payload:true},
        });
        const runs = records.filter(r=>r.kind==="run").map(r=>r.payload as unknown as WorkflowRun);
        const busy = hotspotLeaseConflict(ids, runs, leases.map(l=>({...l,leaseUntil:l.leaseUntil.toISOString(),
          scheduledFor:l.scheduledFor.toISOString()})), clock.now, tasks);
        ownerChecks = {
          activeTaskIds:new Set(busy ? ids : []),
          optimizations:records.filter(r=>r.kind==="optimization").map(r=>r.payload as unknown as WorkflowOptimization),
          approvals:records.filter(r=>r.kind==="approval").map(r=>r.payload as unknown as WorkflowApproval),
        };
      }
      const keywordPlan=input.action==="admitOriginal"?await readSignal(input.workDay,"keyword-plan",0,tx,input.start):undefined;
      let blogReadback;
      let inactiveLegacyIds:Set<string>|undefined;
      if(input.action==="recoverBrWriter"){
        const events=await tx.seoWorkflowEvent.findMany({
          where:{kind:agendaKind,recordKey:agendaKind+":"+input.start,version:{in:[11,12]}},
          select:{version:true,requestHash:true,payload:true}
        });
        if(!verifiedBrHistory(input,events))conflict();
        const panels=await displayPanels(tx);
        if(!panels||"observationUnavailable" in panels)conflict();
        blogReadback=panels.panels.knowledge.blogReadback;
        const [clock]=await tx.$queryRaw<{now:Date}[]>`SELECT CURRENT_TIMESTAMP AS now`;
        const leases=await tx.seoWorkflowLease.findMany({where:{status:"running",leaseUntil:{gt:clock.now}},
          select:{runId:true,status:true,stage:true,scheduledFor:true,leaseUntil:true}});
        const inUse=new Set([input.runId,input.review.runId]);
        if(leases.some(l=>inUse.has(l.runId)))conflict();
        const records=await tx.seoWorkflowRecord.findMany({where:{kind:"run",
          OR:[{status:"running"},{recordId:{in:leases.map(l=>l.runId)}}]},select:{payload:true}});
        const runs=records.map(r=>r.payload as unknown as WorkflowRun);
        if(runs.some(r=>r.status==="running" && (inUse.has(r.id)||r.taskIds.includes(input.id))))conflict();
        const active=leases.map(l=>({...l,scheduledFor:l.scheduledFor.toISOString(),leaseUntil:l.leaseUntil.toISOString()}));
        inactiveLegacyIds=new Set(tasks.filter(legacyWriterTask)
          .filter(t=>!hotspotLeaseConflict([t.id],runs,active,clock.now,tasks)).map(t=>t.id));
      }
      const saved=prepareAgenda(input,agendas,{
        tasks,plans:get<WorkflowPlan>("plan"),publications:get<WorkflowPublication>("publication"),...ownerChecks,keywordPlan,blogReadback,inactiveLegacyIds,refreshAdmission,advanceAdmission,retainedPricing
      });
      if(input.action==="approveFlex" || input.action==="claim" || input.action==="recoverBrWriter"){
        const order=saved.orders.find(o=>o.id===input.id);
        const approval=order?.flexApproval;
        if(approval){
          // A flex topic must remain a live site member. This check creates
          // neither a TopicMap association nor an assignment to another slot.
          const lookup=await editorialTopicLookup(tx,[approval.keyword]);
          const [word]=lookup.rows;
          if(!lookup.siteActive || lookup.rows.length!==1 || !word.active ||
             word.keywordId!==approval.keywordId || word.query!==approval.keyword ||
             word.language?.split("-")[0]!==approval.queryLanguage ||
             !word.assignments.some(edge=>edge.active && edge.topicId===approval.topicId) ||
             word.tasks.length || word.orders.some(row=>row.id!==input.id)) conflict();
          if(input.action==="recoverBrWriter" && (word.language!=="pt-BR" ||
            word.assignments.length!==1 || word.orders.length!==1 || word.orders[0].state!=="research" ||
            word.orders[0].country!=="BR" || word.orders[0].language!=="pt"))conflict();
        }
      }
      if(input.action==="admitOriginal"){
        const group=input.refresh && keywordPlan?.report.channel==="keyword-plan" &&
          keywordPlan.report.rows.find(row=>row.date===input.order.date && row.country===input.order.country &&
            row.lane===input.order.lane && row.index===input.order.index)?.keywordGroup;
        const queries=[input.order.keyword,...(group?group.secondary.map(s=>s.query):[])];
        const lookup=await editorialTopicLookup(tx,queries);
        const [word]=lookup.rows;
        const memberSecondaries=new Map((input.review.secondaryReview??[])
          .filter(s=>s.member).map(s=>[s.query,s.member!]));
        const native=new Set([...(input.review.secondaryReview?.filter(s=>!s.member).map(s=>s.query)??[]),
          ...(input.refresh?.nativePrimary?[input.order.keyword]:[])]);
        const validMemberSecondary=(s:typeof word)=>{
          const member=memberSecondaries.get(s.query);
          if(!member || !input.refresh || !s.active || s.keywordId!==member.keywordId ||
             s.tasks.length || s.languageStatus==="conflicting" || s.languageStatus==="unverified" ||
             s.languageStatus==="inactive" || s.assignments.some(a=>!a.active))return false;
          if(s.languageStatus==="verified")return s.language===input.order.queryLanguage;
          // Null alone is never authority: the lookup must distinguish genuinely
          // missing proof from conflicts or an invalid stored language audit.
          return s.languageStatus==="missing" && s.language===null && !!member.languageConfirmation;
        };
        if(!lookup.siteActive || lookup.rows.length!==queries.length ||
           lookup.rows.some((s,i)=>s.query!==queries[i] || s.orders.some(order=>
             !input.retainedOrder || order.id!==input.retainedOrder.id) ||
             (memberSecondaries.has(s.query) ? !validMemberSecondary(s) :
               native.has(s.query) ? s.active || s.keywordId!==null || s.language!==null ||
               s.assignments.length || s.tasks.length : !s.active || s.language!==input.order.queryLanguage)) ||
           input.topicBinding &&
           (word.keywordId!==input.topicBinding.keywordId ||
            !word.assignments.some(a=>a.active&&a.audited&&a.topicId===input.topicBinding!.topicId))) conflict();
        if(input.refresh){
          // A keyword outside the site membership query may still exist globally,
          // including inactive records. Only genuinely absent terms qualify.
          if(native.size && (await tx.keyword.findMany({
            where:{text:{in:[...native]}},select:{id:true}
          })).length) conflict();
          if(!group || word.keywordId!==input.refresh.keywordId ||
            lookup.rows.some(s=>s.tasks.some(t=>!["published","verified"].includes(t.status) ||
                !tasks.some(task=>task.id===t.id && task.pageUrl===input.order.pageUrl)))) conflict();
        }else if(word.tasks.length)conflict();
      }
      const bindings = saved.orders.filter(o => o.lane === "regular" &&
        (input.action==="admitOriginal" && input.order.id===o.id ||
         (input.action === "claim" || input.action === "bind") && o.id === input.id ||
         input.action === "replace" && input.orders.some(n => n.id === o.id && n.state === "assigned")));
      if (bindings.length) {
        const topics = await editorialTopics(tx, [saved,...agendas.filter(a=>a.start!==saved.start)]);
        for (const order of bindings) {
          const matches = topics.filter(row => row.start===saved.start && row.ownedTopic.originalOrderId === order.id);
          const topic = matches[0]?.ownedTopic;
          if (matches.length !== 1 || topic.sourceHash !== order.sourceHash || topic.targetUrl !== order.pageUrl ||
              topic.query !== order.keyword || topic.queryLanguage !== order.queryLanguage) conflict();
        }
      }
      if(preview)return {...agendaReceipt(saved),requestId:input.requestId,preview:true,write:false,
        ...(input.action==="recoverBrWriter"?{expectedDigest:brRecoveryDigest(input)}:{})};
      const key=agendaKind+":"+saved.start,version=saved.version;
      const data={version,payload:saved as unknown as Prisma.InputJsonValue};
      if(input.version===0)await tx.seoWorkflowRecord.create({data:{key,kind:agendaKind,recordId:saved.start,weekStart:saved.start,
        siteDomain,status:"internal",...data}});
      else if((await tx.seoWorkflowRecord.updateMany({where:{key,version:input.version},data})).count!==1)conflict();
      await tx.seoWorkflowEvent.create({data:{requestId,requestHash,kind:agendaKind,recordKey:key,version,
        payload:{input,saved} as unknown as Prisma.InputJsonValue}});
      const originalIds=new Set(agendas.flatMap(a=>[...a.orders,...a.researchPool??[]].map(o=>o.id)));
      for(const order of saved.orders) {
        const group=input.action==="admitOriginal" && input.order.id===order.id && keywordPlan?.report.channel==="keyword-plan"
          ? keywordPlan.report.rows.find(r=>r.date===order.date && r.country===order.country && r.lane===order.lane && r.index===order.index)?.keywordGroup:null;
        await retainOrderIntake(tx,order,saved.version,new Date(),!originalIds.has(order.id),
          input.action==="claim" && order.id===input.id?true:undefined,group?.secondary.map(s=>s.query)??[],false,
          input.action==="admitOriginal"&&input.order.id===order.id?input.retainedOrder?.carryReason:undefined);
      }
      return agendaReceipt(saved);
    },{isolationLevel:"Serializable",timeout:20000});
    return respond(receipt);
  }catch(err){
    if(err instanceof Prisma.PrismaClientKnownRequestError&&["P2002","P2034"].includes(err.code))
      return workflowErrorResponse(new WorkflowError("agenda_conflict","请刷新后再保存。",409));
    return workflowErrorResponse(err);
  }
}
