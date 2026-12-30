import { observationDay } from "../reporting-clock";
import { prisma } from "../prisma";
import { shiftDay } from "../seo-date-range";
import { seoLoopStoredSchema } from "../seo-loop";
import { readSignal,ctrTasks } from "./seo-signals";
import { signalSchema } from "../seo-signals";

export async function overviewSources(day:string,start=shiftDay(day,-6),live=true){
  const lookback=(Date.parse(day)-Date.parse(start))/86400000;
  if(!Number.isInteger(lookback)||lookback<0||lookback>6)throw Error("invalid_signal_week");
  const missing:string[]=[];
  const optional=async <T>(name:string,load:()=>Promise<T>)=>{
    try{return await load()}catch{missing.push(name);return null}
  };
  const [ahrefs,ctr,topics,loops]=await Promise.all([
    optional("Ahrefs",()=>readSignal(day,"ahrefs",lookback)),
    live?optional("CTR",()=>readSignal(day,"ctr",6)):null,
    optional("行业线索",async()=>{
      const rows=await prisma.seoReportVersion.findMany({
        where:{kind:"SEO_OVERVIEW_V1_TOPICS",siteDomain:"flatkey.ai",periodStart:{gte:new Date(start),lte:new Date(day)}},
        orderBy:{id:"desc"},distinct:["periodStart"],select:{payload:true,periodStart:true}
      });
      return rows.flatMap(row=>{
        const s=signalSchema.parse(row.payload);
        return s.channel==="topics"&&s.day===row.periodStart.toISOString().slice(0,10)?[s]:[];
      });
    }),
    optional("模型巡检",async()=>{
      const rows=await prisma.seoWorkflowRecord.findMany({
        where:{kind:"seo_loop",siteDomain:"flatkey.ai",recordId:{gte:"seo-loop-"+start.replaceAll("-",""),lt:"seo-loop-"+shiftDay(day,1).replaceAll("-","")},
          OR:[{recordId:{contains:"-models"}},{recordId:{contains:"-hotspot-"}}]},
        orderBy:{recordId:"desc"},select:{payload:true,recordId:true}
      });
      return rows.flatMap(row=>{
        const saved=seoLoopStoredSchema.safeParse(row.payload);
        if(!saved.success||saved.data.report.id!==row.recordId){if(!missing.includes("模型巡检"))missing.push("模型巡检");return []}
        return [saved.data];
      });
    })
  ]);
  // A prior stored report has its own date. Never fill a missing current week.
  const reference=!ahrefs&&live
    ? await optional("Ahrefs 历史",()=>readSignal(shiftDay(start,-1),"ahrefs",3650)) : null;
  const report=ctr?.report.channel==="ctr"?ctr.report:null;
  // A sparse week may end several days after its last capture. Compare that
  // capture to the same weekday, even if later prior-week captures exist.
  const [prior,tasks,previousRanks]=await Promise.all([
    ahrefs ? optional("Ahrefs 上期",()=>readSignal(shiftDay(ahrefs.report.day,-7),"ahrefs",0)) : null,
    report ? optional("低点击任务",()=>ctrTasks(report)) : [],
    ahrefs?.report.channel==="ahrefs" && ahrefs.report.rankings?.length ?
      optional("Ahrefs 排名对比",async()=>{
        const day=ahrefs.report.day;
        const rows=await prisma.seoReportVersion.findMany({
          where:{kind:"SEO_OVERVIEW_V1_AHREFS",siteDomain:"flatkey.ai",
            periodStart:{gte:new Date(shiftDay(day,-35)),lt:new Date(day)}},
          orderBy:{id:"desc"},distinct:["periodStart"],select:{payload:true,periodStart:true}
        });
        for(const row of rows){
          const parsed=signalSchema.safeParse(row.payload);
          if(!parsed.success)continue;
          const r=parsed.data;
          if(r.channel==="ahrefs" && r.day===row.periodStart.toISOString().slice(0,10) && r.rankings &&
             r.source!==ahrefs.report.source && Date.parse(r.observedAt)<Date.parse(ahrefs.report.observedAt) &&
             observationDay(r.observedAt)<observationDay(ahrefs.report.observedAt))return r;
        }
        return null;
      }) : null
  ]);
  return {previousRanks,referenceAhrefs:reference?.report.channel==="ahrefs"?reference.report:null,previousAhrefs:prior?.report.channel==="ahrefs"?prior.report:null,ahrefs:ahrefs?.report.channel==="ahrefs"?ahrefs.report:null,ctr:report,tasks:tasks??[],
    topics:topics??[],loops:loops??[],missing};
}
