import { z } from "zod";
import { authorizeAnalyticsRead, privateAnalyticsHeaders } from "@/lib/seo-analytics-access";
import { readWorkflowBody } from "@/lib/seo-workflow-http";
import { ensure } from "@/lib/portfolio";
import { portfolioScope } from "@/lib/portfolio-access";
import { failure, input, list, projectRun, receipt, record, type Access } from "@/lib/services/portfolio";
import { jobs, type Job } from "@/lib/portfolio-jobs";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const respond=(data:unknown,status=200)=>Response.json(data,{status,headers:privateAnalyticsHeaders});
async function authorize(request:Request):Promise<Access> {
  const access=portfolioScope(request);
  ensure(access.ingest || await authorizeAnalyticsRead(request),"scope",403);
  return access;
}
const run=z.strictObject({job:z.string().refine(k=>Object.hasOwn(jobs,k)),day:z.iso.date(),slot:z.string().regex(/^\d\d:\d\d$/),
  opening:z.string().regex(/^[0-9a-f]{64}$/)});
export async function GET(request:Request) {
  try {
    const access=await authorize(request);
    const query=new URL(request.url).searchParams;
    if(query.has("queue")) {
      const {site,queue}=z.strictObject({site:z.string().regex(/^site-[0-9a-f]{24}$/),
        queue:z.enum(["newToday","deferredToday","overdue"])}).parse(Object.fromEntries(query));
      ensure(query.size===2,"invalid");
      return respond(await list(access,site,new Date(),undefined,queue));
    }
    if(query.has("digest")) {
      const digest=z.string().regex(/^[0-9a-f]{64}$/).parse(query.get("digest"));
      const site=z.string().regex(/^site-[0-9a-f]{24}$/).parse(query.get("site"));
      return respond(await receipt(access,site,digest));
    }
    if(query.has("job")) {
      const {job,day,slot,opening}=run.parse(Object.fromEntries(query));
      return respond({job,day,slot,opening,sites:await projectRun(access,job as Job,day,slot,opening)});
    }
    return respond(await list(access,query.get("site")??undefined));
  } catch(error) {
    const result=failure(error);
    return respond({code:result.code},result.status);
  }
}
export async function POST(request:Request) {
  try {
    const access=await authorize(request);
    const data=input.parse(await readWorkflowBody(request,256*1024));
    return respond(await record(access,data));
  } catch(error) {
    const result=failure(error);
    return respond({code:result.code},result.status);
  }
}
