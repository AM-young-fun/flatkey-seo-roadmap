import { prisma } from "../prisma";
import { shiftDay } from "../seo-date-range";
import { seoLoopStoredSchema } from "../seo-loop";
import { readSignal,ctrTasks } from "./seo-signals";
import { signalSchema } from "../seo-signals";

export async function overviewSources(day:string){
  const start=shiftDay(day,-6);
  const missing:string[]=[];
  const optional=async <T>(name:string,load:()=>Promise<T>)=>{
    try{return await load()}catch{missing.push(name);return null}
  };
  const [ahrefs,ctr,topics,loops]=await Promise.all([
    optional("Ahrefs",()=>readSignal(day,"ahrefs",6)),
    optional("CTR",()=>readSignal(day,"ctr",6)),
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
  const report=ctr?.report.channel==="ctr"?ctr.report:null;
  const tasks=report?await optional("低点击任务",()=>ctrTasks(report)):[];
  return {ahrefs:ahrefs?.report.channel==="ahrefs"?ahrefs.report:null,ctr:report,tasks:tasks??[],
    topics:topics??[],loops:loops??[],missing};
}
