import { prisma } from "../prisma";
import type { Prisma } from "@prisma/client";
import { ctrActionId, ctrReport, ctrReportId, type Ctr } from "../ctr-work";
import { seoLoopStoredSchema } from "../seo-loop";
import type { WorkflowTask } from "../seo-workflow";
import { shiftDay } from "../seo-date-range";
import { matchesModelSearch, matchesBehaviorTraffic, advanceSignal, saveSignalArgs, signalDigest, signalSchema, type Signal, type SignalRecord } from "../seo-signals";

const siteDomain="flatkey.ai";
type Channel=Signal["channel"];
const kind=(channel:Channel)=>"SEO_OVERVIEW_V1_"+channel.toUpperCase();
const key=(r:Signal,revision:number)=>[kind(r.channel),...(r.channel==="site-ahrefs"?[r.site]:[]),r.day,String(revision).padStart(10,"0")].join(":");

export async function readSignal(day:string,channel:Channel,lookback=0,db:Prisma.TransactionClient=prisma,week?:string,site?:string):Promise<SignalRecord|null>{
  if((channel==="site-ahrefs")!==(site!==undefined))throw Error("source_conflict");
  const domain=site??siteDomain;
  const row=await db.seoReportVersion.findFirst({
    where:{siteDomain:domain,kind:kind(channel),...(week && channel==="keyword-plan"?{payload:{path:["week"],equals:week}}:{}),periodStart:{gte:new Date(shiftDay(day,-lookback)),lte:new Date(day)}},
    orderBy:{id:"desc"},select:{id:true,payload:true}
  });
  if(!row)return null;
  const report=signalSchema.parse(row.payload);
  const revision=Number(row.id.split(":").pop());
  if(report.day>day||report.day<shiftDay(day,-lookback)||report.channel!==channel||report.site!==domain||
    !Number.isSafeInteger(revision)||revision<1||row.id!==key(report,revision))throw Error("invalid_record");
  return {report,revision,digest:signalDigest(report)};
}

// Read once for both periods including the one/two-day storage offset. Historical
// pins stay immutable; only a validated latest revision for each storage day is eligible.
export async function readTrafficReports(start:string,end:string){
  const rows=await prisma.seoReportVersion.findMany({
    where:{siteDomain,kind:kind("module-traffic"),
      periodStart:{gte:new Date(shiftDay(start,1)),lte:new Date(shiftDay(end,2))}},
    orderBy:{id:"desc"},distinct:["periodStart"],select:{id:true,payload:true,periodStart:true}
  });
  return rows.flatMap(row=>{
    const parsed=signalSchema.safeParse(row.payload);
    if(!parsed.success||parsed.data.channel!=="module-traffic")return [];
    const r=parsed.data,rev=Number(row.id.split(":").at(-1));
    if(row.periodStart.toISOString().slice(0,10)!==r.day||!Number.isSafeInteger(rev)||rev<1||row.id!==key(r,rev))return [];
    return [r];
  });
}

// Preserve each independently verified release and review by its original task.
export async function modelEvidenceReports(db:Prisma.TransactionClient=prisma){
  const rows=await db.seoReportVersion.findMany({
    where:{siteDomain,kind:kind("model-evidence")},orderBy:{id:"asc"},select:{id:true,payload:true}
  });
  return rows.map(row=>{
    const report=signalSchema.parse(row.payload);
    if(report.channel!=="model-evidence"||row.id!==key(report,1))throw Error("invalid_model_evidence");
    return report;
  });
}

export async function modelSearchReports(db: Prisma.TransactionClient = prisma) {
  const rows = await db.seoReportVersion.findMany({
    where: { siteDomain, kind: kind("model-gsc") }, orderBy: { id: "desc" }, select: { id: true, payload: true },
  });
  return rows.map(row => {
    const report = signalSchema.parse(row.payload);
    if (report.channel !== "model-gsc" || row.id !== key(report, 1)) throw Error("invalid_model_search");
    return report;
  });
}

export async function ctrTasks(report:Ctr,db:Prisma.TransactionClient=prisma){
  const recordId=ctrReportId(report.day);
  const loop=await db.seoWorkflowRecord.findUnique({where:{key:"seo_loop:"+recordId,siteDomain,kind:"seo_loop"},select:{payload:true}});
  if(!loop)return [];
  const links=seoLoopStoredSchema.parse(loop.payload).taskLinks??{};
  const rows=await db.seoWorkflowRecord.findMany({where:{kind:"task",siteDomain,recordId:{in:[...new Set(Object.values(links))]}},
    select:{payload:true}});
  const tasks=rows.map(row=>row.payload as unknown as WorkflowTask);
  return report.items.flatMap((t,index)=>{
    const id=ctrActionId(t);
    const task=tasks.find(a=>a.id===links[id]&&a.pageUrl==="https://flatkey.ai"+t.path&&a.loopWork?.group==="growth"&&
      !a.loopWork.withdrawn&&!a.deletedAt&&a.loopWork.signals.some(s=>s.id===id&&s.reportId===recordId));
    return task?[{index,id:task.id,status:task.status,week:task.weekStart,version:task.version}]:[];
  });
}

export async function saveSignal(input:unknown){
  const args=saveSignalArgs.parse(input);
  // Serialize the two related append-only reports so the revenue comparison and
  // the behavior write see one parent revision even during a collector handoff.
  if(args.report.channel==="behavior"||args.report.channel==="module-traffic"){
    const lock="seo-behavior-source:"+args.report.day;
    return prisma.$transaction(async tx=>{
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lock}))`;
      return persist(args,tx);
    },{maxWait:10000,timeout:30000});
  }
  if(args.report.channel!=="ctr")return persist(args,prisma);
  return prisma.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('flatkey-seo-workflow-claims-v1'))`;
    return persist(args,tx);
  },{maxWait:10000,timeout:30000});
}

async function persist(args:ReturnType<typeof saveSignalArgs.parse>,db:Prisma.TransactionClient){
  const {report}=args;
  const {day,channel}=report;
  const scope=report.channel==="site-ahrefs"?report.site:undefined;
  const previous=await readSignal(day,channel,0,db,undefined,scope);
  const next=advanceSignal(previous,args);
  if (report.channel === "model-gsc" && next !== previous) {
    const anchor = await readSignal(report.evidenceDay, "model-evidence", 0, db);
    if (anchor?.report.channel !== "model-evidence" || !matchesModelSearch(report, anchor.report)) {
      throw Error("source_conflict");
    }
  }
  if(report.channel==="model-evidence"&&next!==previous){
    const evidence=[...report.releases,...report.reviews];
    const tasks=await db.seoWorkflowRecord.findMany({
      where:{kind:"task",siteDomain,recordId:{in:evidence.map(i=>i.taskId)}},select:{payload:true}
    });
    const records=tasks.map(t=>t.payload as unknown as WorkflowTask);
    if(!evidence.every(i=>records.some(t=>t.id===i.taskId && !t.deletedAt && t.pageUrl==="https://flatkey.ai"+i.path &&
      t.loopWork?.group==="models" && !t.loopWork.withdrawn && t.loopWork.signals.some(s=>s.id===i.actionId &&
        s.reportId===i.reportId))))throw Error("model_task_binding_failed");
  }
  if(report.channel==="behavior"&&report.gaSource&&next!==previous){
    const anchor=(await readSignal(day,"module-traffic",0,db))?.report;
    if(anchor?.channel!=="module-traffic"||!matchesBehaviorTraffic(report,anchor))throw Error("source_conflict");
  }
  if(channel==="cluster-baseline"&&next!==previous){
    const last=(await readSignal(day,channel,3650,db))?.report;
    if(last?.channel==="cluster-baseline" && (last.window.asOf>=report.window.asOf ||
       last.window.end>=report.window.end || last.projection===report.projection))throw Error("source_conflict");
  }
  if(channel==="ctr"&&previous===next&&args.expectedRevision!==previous.revision&&args.expectedRevision!==previous.revision-1)
    throw Error("revision_conflict");
  if(next!==previous){
    // Appending one revision per channel and day prevents stale or concurrent overwrites.
    await db.seoReportVersion.createMany({data:[{
      id:key(report,next.revision),siteDomain:report.site,kind:kind(channel),periodStart:new Date(day),
      periodEnd:new Date(day),payload:next.report
    }],skipDuplicates:true});
  }
  const stored=await readSignal(day,channel,0,db,undefined,scope);
  if(stored?.revision!==next.revision||stored.digest!==next.digest)throw Error("revision_conflict");
  const receipt={day,channel,...(scope?{site:scope}:{}),revision:stored.revision,digest:stored.digest,releaseAllowed:false};
  if(report.channel!=="ctr")return receipt;
  const {saveDatabase}=await import("./seo-loop");
  const result=await saveDatabase({action:"publish",report:ctrReport(report)},db);
  const tasks=await ctrTasks(report,db);
  if(tasks.length!==report.items.length)throw Error("task_binding_failed");
  return {...receipt,tasks,taskChanged:result.changed};
}
